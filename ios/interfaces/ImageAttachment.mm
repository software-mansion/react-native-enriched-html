#import "ImageAttachment.h"
#import "extensions/ImageExtension.h"

// NSTextStorage frequently recreates NSTextAttachment objects during attribute
// invalidation (e.g. on every keystroke). Without this cache each recreation
// would trigger a fresh async network/disk load, causing images to flicker or
// disappear temporarily. Caching by URI ensures that once an image is loaded it
// is reused instantly for all subsequent attachment instances with the same
// URI
static NSCache<NSString *, UIImage *> *ImageAttachmentCache(void) {
  static NSCache<NSString *, UIImage *> *cache = nil;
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

typedef void (^ImageCompletion)(UIImage *image);

// Called on the main thread, which owns the waiting lists and delivers results.
+ (void)loadImageWithURI:(NSString *)uri
              completion:(ImageCompletion)completion {
  NSURL *url = uri.length ? [NSURL URLWithString:uri] : nil;
  if (!url) {
    completion(nil);
    return;
  }

  UIImage *cached = [ImageAttachmentCache() objectForKey:uri];
  if (cached) {
    completion(cached);
    return;
  }

  static NSMutableDictionary<NSString *, NSMutableArray<ImageCompletion> *>
      *pending = [NSMutableDictionary dictionary];
  if (pending[uri]) {
    [pending[uri] addObject:completion];
    return;
  }
  pending[uri] = [NSMutableArray arrayWithObject:completion];

  void (^decode)(NSData *) = ^(NSData *bytes) {
    UIImage *image = bytes ? [UIImage animatedImageWithData:bytes] : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
      if (image) {
        CGFloat scale = image.scale;
        NSUInteger cost = (NSUInteger)(image.size.width * scale *
                                       image.size.height * scale * 4.0);
        [ImageAttachmentCache() setObject:image forKey:uri cost:cost];
      }
      NSArray<ImageCompletion> *callbacks = pending[uri];
      [pending removeObjectForKey:uri];
      for (ImageCompletion callback in callbacks) {
        callback(image);
      }
    });
  };

  NSString *scheme = url.scheme.lowercaseString;
  if ([scheme isEqualToString:@"http"] || [scheme isEqualToString:@"https"]) {
    [[[NSURLSession sharedSession]
          dataTaskWithURL:url
        completionHandler:^(NSData *data, NSURLResponse *response,
                            NSError *error) {
          NSInteger status = ((NSHTTPURLResponse *)response).statusCode;
          decode(!error && status >= 200 && status < 300 ? data : nil);
        }] resume];
  } else {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      decode([NSData dataWithContentsOfURL:url]);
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
  [ImageAttachment loadImageWithURI:self.uri
                         completion:^(UIImage *image) {
                           self.storedAnimatedImage =
                               image ?: [UIImage systemImageNamed:@"photo"];
                           [self notifyUpdate];
                         }];
}

@end
