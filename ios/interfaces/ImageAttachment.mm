#import "ImageAttachment.h"
#import "extensions/ImageExtension.h"
#import "utils/AttachmentLayoutUtils.h"
#import <React/RCTLog.h>

static NSCache<NSString *, UIImage *> *LocalImageCache(void) {
  static NSCache<NSString *, UIImage *> *cache = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    cache = [[NSCache alloc] init];
    cache.totalCostLimit = 100 * 1024 * 1024; // 100 MB
  });
  return cache;
}

static NSURLSession *RemoteImageSession(void) {
  static NSURLSession *session;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    NSURL *caches =
        [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory
                                             inDomains:NSUserDomainMask]
            .firstObject;
    NSURL *directory =
        [caches URLByAppendingPathComponent:@"enriched-inline-images"
                                isDirectory:YES];
    NSURLSessionConfiguration *config =
        NSURLSessionConfiguration.defaultSessionConfiguration;
    // A single response can use about 5% of the disk cache.
    config.URLCache =
        [[NSURLCache alloc] initWithMemoryCapacity:512 * 1024
                                      diskCapacity:50 * 1024 * 1024
                                      directoryURL:directory];
    session = [NSURLSession sessionWithConfiguration:config];
  });
  return session;
}

@implementation ImageAttachment

- (instancetype)initWithImageData:(ImageData *)data {
  self = [super initWithURI:data.uri width:data.width height:data.height];
  if (!self)
    return nil;

  _imageData = data;
  // Assign an empty image to reserve layout space within the text system.
  // The actual image is not drawn here; it is rendered and overlaid by a
  // separate ImageView.
  self.image = [UIImage new];

  [self loadAsync];
  return self;
}

- (CGRect)attachmentBoundsForTextContainer:(NSTextContainer *)textContainer
                      proposedLineFragment:(CGRect)lineFrag
                             glyphPosition:(CGPoint)position
                            characterIndex:(NSUInteger)charIndex {
  CGRect baseBounds = self.bounds;

  baseBounds.size = [AttachmentLayoutUtils clampedSize:baseBounds.size
                                   forCharacterAtIndex:charIndex
                                       inTextContainer:textContainer];

  if (!textContainer.layoutManager.textStorage ||
      charIndex >= textContainer.layoutManager.textStorage.length) {
    return baseBounds;
  }

  UIFont *font =
      [textContainer.layoutManager.textStorage attribute:NSFontAttributeName
                                                 atIndex:charIndex
                                          effectiveRange:NULL];
  if (!font) {
    return baseBounds;
  }

  // Extend the layout bounds below the baseline by the font's descender.
  // Without this, a line containing only the attachment has no descender space
  // below the baseline, but adding a text character introduces it — causing
  // the line height to jump.  By reserving descender space upfront the line
  // height stays consistent regardless of whether text is present.
  CGFloat descender = font.descender;
  return CGRectMake(baseBounds.origin.x, descender, baseBounds.size.width,
                    baseBounds.size.height - descender);
}

typedef void (^ImageCompletion)(UIImage *image, NSString *unsupportedFormat);

// Called on the main thread, which also delivers results.
+ (void)loadImageWithURI:(NSString *)uri
              completion:(ImageCompletion)completion {
  NSURL *url = uri.length ? [NSURL URLWithString:uri] : nil;
  if (!url) {
    completion(nil, nil);
    return;
  }

  NSString *scheme = url.scheme.lowercaseString;
  BOOL isRemote =
      [scheme isEqualToString:@"http"] || [scheme isEqualToString:@"https"];
  if (!isRemote) {
    UIImage *cached = [LocalImageCache() objectForKey:uri];
    if (cached) {
      completion(cached, nil);
      return;
    }
  }

  static NSMutableDictionary<NSString *, NSMutableArray<ImageCompletion> *>
      *pending = [NSMutableDictionary dictionary];
  @synchronized(pending) {
    if (pending[uri]) {
      [pending[uri] addObject:completion];
      return;
    }
    pending[uri] = [NSMutableArray arrayWithObject:completion];
  }

  void (^decodeAndNotify)(NSData *) = ^(NSData *bytes) {
    // Only share the transfer. Later requests must check HTTP freshness.
    NSArray<ImageCompletion> *callbacks;
    @synchronized(pending) {
      callbacks = pending[uri];
      [pending removeObjectForKey:uri];
    }
    UIImage *image = bytes ? [UIImage animatedImageWithData:bytes] : nil;
    if (!isRemote && image) {
      CGFloat scale = image.scale;
      NSUInteger frameBytes = (NSUInteger)(image.size.width * scale *
                                           image.size.height * scale * 4.0);
      NSUInteger cost = frameBytes * MAX(image.images.count, 1UL);
      [LocalImageCache() setObject:image forKey:uri cost:cost];
    }
    NSString *unsupportedFormat =
        bytes && !image ? EnrichedUnsupportedImageFormat(bytes) : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
      for (ImageCompletion callback in callbacks) {
        callback(image, unsupportedFormat);
      }
    });
  };

  if (isRemote) {
    [[RemoteImageSession()
          dataTaskWithURL:url
        completionHandler:^(NSData *data, NSURLResponse *response,
                            NSError *error) {
          NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
          BOOL success =
              !error && http.statusCode >= 200 && http.statusCode < 300;
          decodeAndNotify(success ? data : nil);
        }] resume];
  } else {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      decodeAndNotify([NSData dataWithContentsOfURL:url]);
    });
  }
}

- (void)loadAsync {
  if (![NSThread isMainThread]) {
    dispatch_async(dispatch_get_main_queue(), ^{
      [self loadAsync];
    });
    return;
  }
  [ImageAttachment
      loadImageWithURI:self.uri
            completion:^(UIImage *image, NSString *unsupportedFormat) {
              if (unsupportedFormat &&
                  !self.imageData.didWarnForUnsupportedFormat) {
                self.imageData.didWarnForUnsupportedFormat = YES;
                RCTLogWarn(@"[EnrichedHTML] Unsupported inline image format "
                           @"(%@) on iOS.",
                           unsupportedFormat);
              }
              self.storedAnimatedImage =
                  image ?: [UIImage systemImageNamed:@"photo"];
              [self notifyUpdate];
            }];
}

@end
