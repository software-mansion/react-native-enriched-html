#import "ImageAttachment.h"
#import "extensions/ImageExtension.h"
#import <React/RCTLog.h>

// Local files are keyed by URI. Remote images are keyed by the response bytes
// so NSURLSession still decides when to fetch or revalidate each URL.
static NSCache<id, UIImage *> *ImageAttachmentCache(void) {
  static NSCache<id, UIImage *> *cache = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    cache = [[NSCache alloc] init];
    cache.totalCostLimit = 100 * 1024 * 1024; // 100 MB
  });
  return cache;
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
    UIImage *cached = [ImageAttachmentCache() objectForKey:uri];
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

  NSArray<ImageCompletion> * (^takeCallbacks)(void) = ^{
    @synchronized(pending) {
      NSArray<ImageCompletion> *callbacks = pending[uri];
      [pending removeObjectForKey:uri];
      return callbacks;
    }
  };

  void (^decodeAndNotify)(NSData *, id) = ^(NSData *bytes, id cacheKey) {
    // New remote loads must check HTTP freshness even while we decode.
    NSArray<ImageCompletion> *callbacks = isRemote ? takeCallbacks() : nil;
    UIImage *image =
        cacheKey ? [ImageAttachmentCache() objectForKey:cacheKey] : nil;
    if (!image && bytes) {
      image = [UIImage animatedImageWithData:bytes];
      if (image && cacheKey) {
        CGFloat scale = image.scale;
        NSUInteger frameBytes = (NSUInteger)(image.size.width * scale *
                                             image.size.height * scale * 4.0);
        NSUInteger cost = frameBytes * MAX(image.images.count, 1UL);
        [ImageAttachmentCache() setObject:image
                                   forKey:cacheKey
                                     cost:cost + (isRemote ? bytes.length : 0)];
      }
    }
    NSString *unsupportedFormat =
        bytes && !image ? EnrichedUnsupportedImageFormat(bytes) : nil;
    if (!isRemote) {
      callbacks = takeCallbacks();
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      for (ImageCompletion callback in callbacks) {
        callback(image, unsupportedFormat);
      }
    });
  };

  if (isRemote) {
    [[[NSURLSession sharedSession]
          dataTaskWithURL:url
        completionHandler:^(NSData *data, NSURLResponse *response,
                            NSError *error) {
          NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
          if (error || http.statusCode < 200 || http.statusCode >= 300) {
            decodeAndNotify(nil, nil);
            return;
          }
          NSString *cacheControl =
              [http valueForHTTPHeaderField:@"Cache-Control"];
          BOOL noStore =
              [cacheControl.lowercaseString containsString:@"no-store"];
          decodeAndNotify(data, noStore ? nil : data);
        }] resume];
  } else {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      decodeAndNotify([NSData dataWithContentsOfURL:url], uri);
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
