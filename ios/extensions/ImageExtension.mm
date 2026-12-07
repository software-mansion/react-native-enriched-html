#import "ImageExtension.h"
#import <ImageIO/ImageIO.h>
#include <cmath>
#include <cstring>
#include <vector>

#if __has_feature(objc_arc)
#define toCF (__bridge CFTypeRef)
#define fromCF (__bridge id)
#else
#define toCF (CFTypeRef)
#define fromCF (id)
#endif

@interface EnrichedSVGRoot : NSObject <NSXMLParserDelegate>
@property(nonatomic) BOOL isSVG;
@end

@implementation EnrichedSVGRoot
- (void)parser:(NSXMLParser *)parser
    didStartElement:(NSString *)elementName
       namespaceURI:(NSString *)namespaceURI
      qualifiedName:(NSString *)qualifiedName
         attributes:(NSDictionary<NSString *, NSString *> *)attributeDict {
  self.isSVG = [elementName isEqualToString:@"svg"] &&
               [namespaceURI isEqualToString:@"http://www.w3.org/2000/svg"];
  [parser abortParsing];
}
@end

NSString *EnrichedImageFormatFromData(NSData *data) {
  NSUInteger length = MIN(data.length, 4096);
  const uint8_t *bytes = (const uint8_t *)data.bytes;

  if (length >= 16 && memcmp(bytes + 4, "ftyp", 4) == 0) {
    uint32_t boxSize = (uint32_t)bytes[0] << 24 | (uint32_t)bytes[1] << 16 |
                       (uint32_t)bytes[2] << 8 | (uint32_t)bytes[3];
    if (boxSize < 16 || boxSize % 4 || boxSize > length) {
      return nil;
    }
    for (NSUInteger i = 8; i < boxSize; i += i == 8 ? 8 : 4) {
      if (memcmp(bytes + i, "avif", 4) == 0 ||
          memcmp(bytes + i, "avis", 4) == 0) {
        return @"image/avif";
      }
      if (memcmp(bytes + i, "heic", 4) == 0 ||
          memcmp(bytes + i, "heix", 4) == 0 ||
          memcmp(bytes + i, "hevc", 4) == 0 ||
          memcmp(bytes + i, "hevx", 4) == 0) {
        return @"image/heic";
      }
    }
    return nil;
  }

  NSData *prefix = [data subdataWithRange:NSMakeRange(0, length)];
  NSXMLParser *parser = [[NSXMLParser alloc] initWithData:prefix];
  EnrichedSVGRoot *root = [EnrichedSVGRoot new];
  parser.shouldProcessNamespaces = YES;
  parser.shouldResolveExternalEntities = NO;
  parser.delegate = root;
  [parser parse];
  return root.isSVG ? @"image/svg+xml" : nil;
}

NSString *EnrichedUnsupportedImageFormat(NSData *data) {
  NSString *mime = EnrichedImageFormatFromData(data);
  if (mime == nil) {
    return nil;
  }

  NSDictionary<NSString *, NSArray<NSString *> *> *types = @{
    @"image/avif" : @[ @"public.avif" ],
    @"image/heic" : @[ @"public.heic", @"public.heif" ],
    @"image/svg+xml" : @[ @"public.svg-image" ]
  };
  NSArray<NSString *> *readers =
      CFBridgingRelease(CGImageSourceCopyTypeIdentifiers());
  for (NSString *type in types[mime]) {
    if ([readers containsObject:type]) {
      return nil;
    }
  }
  return mime;
}

// implementation from:
// https://github.com/mayoff/uiimage-from-animated-gif/blob/master/uiimage-from-animated-gif/UIImage%2BanimatedGIF.m
@implementation UIImage (ImageExtension)

static int delayCentisecondsForImageAtIndex(CGImageSourceRef const source,
                                            size_t const i) {
  int delayCentiseconds = 1;
  CFDictionaryRef const properties =
      CGImageSourceCopyPropertiesAtIndex(source, i, NULL);
  if (properties) {
    // Try GIF frame delay first
    CFDictionaryRef formatDict = (CFDictionaryRef)CFDictionaryGetValue(
        properties, kCGImagePropertyGIFDictionary);
    CFStringRef unclampedKey = kCGImagePropertyGIFUnclampedDelayTime;
    CFStringRef delayKey = kCGImagePropertyGIFDelayTime;

    // Fall back to WebP frame delay
    if (!formatDict) {
      formatDict = (CFDictionaryRef)CFDictionaryGetValue(
          properties, kCGImagePropertyWebPDictionary);
      unclampedKey = kCGImagePropertyWebPUnclampedDelayTime;
      delayKey = kCGImagePropertyWebPDelayTime;
    }

    if (formatDict) {
      NSNumber *number = fromCF CFDictionaryGetValue(formatDict, unclampedKey);
      if (number == NULL || [number doubleValue] == 0) {
        number = fromCF CFDictionaryGetValue(formatDict, delayKey);
      }
      if ([number doubleValue] > 0) {
        // ImageIO exposes frame delays in seconds; convert to centiseconds.
        delayCentiseconds = (int)lrint([number doubleValue] * 100);
      }
    }
    CFRelease(properties);
  }
  return delayCentiseconds;
}

// Changed to use std::vector references instead of C-arrays
static void createImagesAndDelays(CGImageSourceRef source, size_t count,
                                  std::vector<CGImageRef> &imagesOut,
                                  std::vector<int> &delayCentisecondsOut) {
  for (size_t i = 0; i < count; ++i) {
    imagesOut[i] = CGImageSourceCreateImageAtIndex(source, i, NULL);
    delayCentisecondsOut[i] = delayCentisecondsForImageAtIndex(source, i);
  }
}

static int sum(const std::vector<int> &values) {
  int theSum = 0;
  for (int value : values) {
    theSum += value;
  }
  return theSum;
}

static int pairGCD(int a, int b) {
  if (a < b)
    return pairGCD(b, a);
  while (true) {
    int const r = a % b;
    if (r == 0)
      return b;
    a = b;
    b = r;
  }
}

static int vectorGCD(const std::vector<int> &values) {
  if (values.empty())
    return 1;

  int gcd = values[0];
  for (size_t i = 1; i < values.size(); ++i) {
    // Note that after I process the first few elements of the vector, `gcd`
    // will probably be smaller than any remaining element. By passing the
    // smaller value as the second argument to `pairGCD`, I avoid making it swap
    // the arguments.
    gcd = pairGCD(values[i], gcd);
  }
  return gcd;
}

static NSArray *frameArray(const std::vector<CGImageRef> &images,
                           const std::vector<int> &delayCentiseconds,
                           int const totalDurationCentiseconds) {
  int const gcd = vectorGCD(delayCentiseconds);
  size_t const frameCount = totalDurationCentiseconds / gcd;

  // Replaced VLA with NSMutableArray for safety and OBJ-C++ compatibility
  NSMutableArray *frames = [NSMutableArray arrayWithCapacity:frameCount];

  for (size_t i = 0; i < images.size(); ++i) {
    UIImage *const frame = [UIImage imageWithCGImage:images[i]];
    for (size_t j = delayCentiseconds[i] / gcd; j > 0; --j) {
      [frames addObject:frame];
    }
  }
  return frames;
}

static void releaseImages(const std::vector<CGImageRef> &images) {
  for (CGImageRef image : images) {
    if (image)
      CGImageRelease(image);
  }
}

static UIImage *animatedImageWithImageSource(CGImageSourceRef const source) {
  size_t const count = CGImageSourceGetCount(source);
  if (count == 0) {
    return nil;
  }

  // Replaced VLAs (variable length arrays) with std::vector
  std::vector<CGImageRef> images(count);
  std::vector<int> delayCentiseconds(count); // in centiseconds

  createImagesAndDelays(source, count, images, delayCentiseconds);

  int const totalDurationCentiseconds = sum(delayCentiseconds);
  NSArray *const frames =
      frameArray(images, delayCentiseconds, totalDurationCentiseconds);

  UIImage *const animation = [UIImage
      animatedImageWithImages:frames
                     duration:(NSTimeInterval)totalDurationCentiseconds /
                              100.0];

  releaseImages(images);
  return animation;
}

static UIImage *
animatedImageWithReleasingSource(CGImageSourceRef CF_RELEASES_ARGUMENT source) {
  if (source) {
    UIImage *const image = animatedImageWithImageSource(source);
    CFRelease(source);
    return image;
  } else {
    return nil;
  }
}

+ (UIImage *)animatedImageWithData:(NSData *)data {
  CGImageSourceRef source =
      CGImageSourceCreateWithData((__bridge CFDataRef)data, NULL);
  if (!source) {
    return nil;
  }

  // Preserve EXIF orientation for static images (e.g. JPEG/HEIC camera photos)
  // by using UIKit decoding path directly.
  if (CGImageSourceGetCount(source) <= 1) {
    CFRelease(source);
    return [UIImage imageWithData:data];
  }

  return animatedImageWithReleasingSource(source);
}

@end
