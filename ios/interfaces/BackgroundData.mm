#import "BackgroundData.h"

NSString *const ParagraphBackgroundAttributeName =
    @"EnrichedParagraphBackground";
NSString *const CustomStyleBackgroundAttributeName =
    @"EnrichedCustomStyleBackground";
NSString *const InlineBackgroundAttributeName = @"EnrichedInlineBackground";

@implementation BackgroundData

- (instancetype)initWithColor:(UIColor *)color
                 borderRadius:(CGFloat)borderRadius {
  self = [super init];
  if (self) {
    _color = color;
    _borderRadius = borderRadius;
  }
  return self;
}

- (BOOL)isEqual:(id)object {
  if (self == object) {
    return YES;
  }
  if (![object isKindOfClass:[BackgroundData class]]) {
    return NO;
  }
  BackgroundData *other = (BackgroundData *)object;
  BOOL equalColor = _color == other.color || [_color isEqual:other.color];
  return equalColor && _borderRadius == other.borderRadius;
}

- (NSUInteger)hash {
  return [_color hash] ^ [@(_borderRadius) hash];
}

@end
