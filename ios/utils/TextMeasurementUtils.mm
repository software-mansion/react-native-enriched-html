#import "TextMeasurementUtils.h"

@implementation TextMeasurementUtils

+ (CGFloat)heightOfAttributedString:(NSAttributedString *)string
                           maxWidth:(CGFloat)maxWidth
               maximumNumberOfLines:(NSUInteger)maximumNumberOfLines
                      lineBreakMode:(NSLineBreakMode)lineBreakMode {
  // Use TextKit measurement so height respects:
  // - maximumNumberOfLines / lineBreakMode
  // - varying line heights (e.g. headings)
  NSTextStorage *textStorage =
      [[NSTextStorage alloc] initWithAttributedString:string];
  NSLayoutManager *layoutManager = [[NSLayoutManager alloc] init];
  NSTextContainer *textContainer =
      [[NSTextContainer alloc] initWithSize:CGSizeMake(maxWidth, CGFLOAT_MAX)];
  textContainer.lineFragmentPadding = 0;
  textContainer.maximumNumberOfLines = maximumNumberOfLines;
  textContainer.lineBreakMode = lineBreakMode;
  [layoutManager addTextContainer:textContainer];
  [textStorage addLayoutManager:layoutManager];
  [layoutManager ensureLayoutForTextContainer:textContainer];

  return ceil(
      [layoutManager usedRectForTextContainer:textContainer].size.height);
}

@end
