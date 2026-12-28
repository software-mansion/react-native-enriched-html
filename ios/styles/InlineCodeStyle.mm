#import "EnrichedTextInputView.h"
#import "extensions/ColorExtension.h"
#import "extensions/FontExtension.h"
#import "interfaces/BackgroundData.h"
#import "interfaces/StyleHeaders.h"
#import "utils/RangeUtils.h"

@implementation InlineCodeStyle

+ (StyleType)getType {
  return InlineCode;
}

- (NSString *)getKey {
  return @"EnrichedInlineCode";
}

- (BOOL)isParagraph {
  return NO;
}

- (void)applyStyling:(NSRange)range {
  // we don't want to apply inline code to newline characters, it looks bad
  NSArray *nonNewlineRanges =
      [RangeUtils getNonNewlineRangesIn:self.host.textView range:range];

  for (NSValue *value in nonNewlineRanges) {
    NSRange subRange = [value rangeValue];

    [self.host.textView.textStorage
        addAttribute:InlineBackgroundAttributeName
               value:[[BackgroundData alloc]
                         initWithColor:[[self.host.config inlineCodeBgColor]
                                           colorWithResolvedAlpha]
                          borderRadius:0]
               range:subRange];
    [self.host.textView.textStorage
        addAttribute:NSForegroundColorAttributeName
               value:[self.host.config inlineCodeFgColor]
               range:subRange];
    [self.host.textView.textStorage
        addAttribute:NSUnderlineColorAttributeName
               value:[self.host.config inlineCodeFgColor]
               range:subRange];
    [self.host.textView.textStorage
        addAttribute:NSStrikethroughColorAttributeName
               value:[self.host.config inlineCodeFgColor]
               range:subRange];
    [self.host.textView.textStorage
        enumerateAttribute:NSFontAttributeName
                   inRange:subRange
                   options:0
                usingBlock:^(id _Nullable value, NSRange fontRange,
                             BOOL *_Nonnull stop) {
                  UIFont *font = (UIFont *)value;
                  if (font != nullptr) {
                    UIFont *newFont = [[[self.host.config monospacedFont]
                        withFontTraits:font] setSize:font.pointSize];
                    [self.host.textView.textStorage
                        addAttribute:NSFontAttributeName
                               value:newFont
                               range:fontRange];
                  }
                }];
  }
}

@end
