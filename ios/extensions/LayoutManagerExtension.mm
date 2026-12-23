#import "LayoutManagerExtension.h"
#import "ColorExtension.h"
#import "interfaces/BackgroundData.h"
#import "interfaces/EnrichedViewHost.h"
#import "interfaces/StyleHeaders.h"
#import "utils/RangeUtils.h"
#import "utils/WeakBox.h"
#import <objc/runtime.h>

@implementation NSLayoutManager (LayoutManagerExtension)

static void const *kInputKey = &kInputKey;

- (id)input {
  WeakBox *box = objc_getAssociatedObject(self, kInputKey);
  return box.value;
}

- (void)setInput:(id)value {
  WeakBox *box = [WeakBox new];
  box.value = value;
  objc_setAssociatedObject(self, kInputKey, box,
                           OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

+ (void)load {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    Class myClass = [NSLayoutManager class];
    SEL originalSelector = @selector(drawBackgroundForGlyphRange:atPoint:);
    SEL swizzledSelector = @selector(my_drawBackgroundForGlyphRange:atPoint:);
    Method originalMethod = class_getInstanceMethod(myClass, originalSelector);
    Method swizzledMethod = class_getInstanceMethod(myClass, swizzledSelector);

    BOOL didAddMethod = class_addMethod(
        myClass, originalSelector, method_getImplementation(swizzledMethod),
        method_getTypeEncoding(swizzledMethod));

    if (didAddMethod) {
      class_replaceMethod(myClass, swizzledSelector,
                          method_getImplementation(originalMethod),
                          method_getTypeEncoding(originalMethod));
    } else {
      method_exchangeImplementations(originalMethod, swizzledMethod);
    }
  });
}

- (void)my_drawBackgroundForGlyphRange:(NSRange)glyphRange
                               atPoint:(CGPoint)origin {
  [self my_drawBackgroundForGlyphRange:glyphRange atPoint:origin];

  id<EnrichedViewHost> host = self.input;
  if (host == nullptr) {
    return;
  }

  NSRange visibleCharRange = [self characterRangeForGlyphRange:glyphRange
                                              actualGlyphRange:NULL];

  [self drawBlockQuotes:host origin:origin visibleCharRange:visibleCharRange];
  [self drawLists:host origin:origin visibleCharRange:visibleCharRange];
  [self drawCodeBlocks:host origin:origin visibleCharRange:visibleCharRange];
  // order matters, we keep the customStyle -> inlineStyles order
  for (NSString *attributeName in
       @[ CustomStyleBackgroundAttributeName, InlineBackgroundAttributeName ]) {
    [self drawTextBackgrounds:host
                attributeName:attributeName
                       origin:origin
             visibleCharRange:visibleCharRange];
  }
}

// Draws text backgrounds, set with the given attribute.
- (void)drawTextBackgrounds:(id<EnrichedViewHost>)host
              attributeName:(NSString *)attributeName
                     origin:(CGPoint)origin
           visibleCharRange:(NSRange)visibleCharRange {
  NSTextStorage *textStorage = host.textView.textStorage;
  NSRange wholeText = NSMakeRange(0, textStorage.length);
  NSMutableArray<StylePair *> *backgrounds = [[NSMutableArray alloc] init];
  [textStorage enumerateAttribute:attributeName
                          inRange:visibleCharRange
                          options:0
                       usingBlock:^(id _Nullable value, NSRange range,
                                    BOOL *_Nonnull stop) {
                         if (value == nullptr || range.length == 0) {
                           return;
                         }
                         // the background can start or end outside of the
                         // visible range
                         NSRange fullRange;
                         [textStorage attribute:attributeName
                                           atIndex:range.location
                             longestEffectiveRange:&fullRange
                                           inRange:wholeText];
                         StylePair *pair = [[StylePair alloc] init];
                         pair.rangeValue = [NSValue valueWithRange:fullRange];
                         pair.styleValue = value;
                         [backgrounds addObject:pair];
                       }];

  for (StylePair *pair in backgrounds) {
    BackgroundData *background = (BackgroundData *)pair.styleValue;
    if (background.color == nullptr ||
        CGColorGetAlpha(background.color.CGColor) == 0) {
      continue;
    }

    NSRange range = [pair.rangeValue rangeValue];
    // parts of the range can use different fonts (e.g. a custom font size on
    // part of it), so take the highest top and the lowest bottom among them,
    // so that the background properly covers every part of it
    __block CGFloat ascender = 0;
    __block CGFloat belowAscender = 0;
    [textStorage enumerateAttribute:NSFontAttributeName
                            inRange:range
                            options:0
                         usingBlock:^(UIFont *_Nullable font, NSRange fontRange,
                                      BOOL *_Nonnull stop) {
                           if (font == nullptr) {
                             return;
                           }
                           ascender = MAX(ascender, font.ascender);
                           belowAscender = MAX(belowAscender,
                                               font.lineHeight - font.ascender);
                         }];
    [background.color setFill];

    NSMutableArray<NSValue *> *lineRects = [[NSMutableArray alloc] init];
    NSArray *nonNewlineRanges = [RangeUtils getNonNewlineRangesIn:host.textView
                                                            range:range];
    for (NSValue *subRangeValue in nonNewlineRanges) {
      NSRange glyphRange =
          [self glyphRangeForCharacterRange:[subRangeValue rangeValue]
                       actualCharacterRange:nullptr];
      [self
          enumerateLineFragmentsForGlyphRange:glyphRange
                                   usingBlock:^(CGRect rect, CGRect usedRect,
                                                NSTextContainer *container,
                                                NSRange lineGlyphRange,
                                                BOOL *stop) {
                                     NSRange lineRange = NSIntersectionRange(
                                         lineGlyphRange, glyphRange);
                                     // trailing whitespace at a soft wrap
                                     // would get a background with nothing
                                     // after it, so trim it off
                                     if (NSMaxRange(lineRange) <
                                         NSMaxRange(glyphRange)) {
                                       lineRange = [self
                                           trimTrailingWhitespaceFromGlyphRange:
                                               lineRange
                                                                    textStorage:
                                                                        textStorage];
                                     }
                                     if (lineRange.length == 0) {
                                       return;
                                     }
                                     CGRect lineRect = [self
                                         boundingRectForGlyphRange:lineRange
                                                   inTextContainer:container];
                                     // place the background around the
                                     // line's baseline, as taller content on
                                     // the line can add space both above and
                                     // below the text; limit it to the
                                     // line so that it doesn't overlap others
                                     CGFloat baseline =
                                         rect.origin.y +
                                         [self locationForGlyphAtIndex:
                                                   lineRange.location]
                                             .y;
                                     CGFloat top = MAX(baseline - ascender,
                                                       CGRectGetMinY(lineRect));
                                     CGFloat bottom =
                                         MIN(baseline + belowAscender,
                                             CGRectGetMaxY(lineRect));
                                     lineRect.origin.y = top;
                                     lineRect.size.height = bottom - top;
                                     [lineRects
                                         addObject:[NSValue valueWithCGRect:
                                                                lineRect]];
                                   }];
    }

    // only the background's start and end get rounded, so a wrapped one still
    // has 4 rounded corners in total
    for (NSUInteger i = 0; i < lineRects.count; i++) {
      CGRect bgRect = [lineRects[i] CGRectValue];
      bgRect.origin.x += origin.x;
      bgRect.origin.y += origin.y;

      if (background.borderRadius <= 0) {
        [[UIBezierPath bezierPathWithRect:bgRect] fill];
        continue;
      }

      UIRectCorner corners = 0;
      if (i == 0) {
        corners = UIRectCornerTopLeft | UIRectCornerBottomLeft;
      }
      if (i == lineRects.count - 1) {
        corners |= UIRectCornerTopRight | UIRectCornerBottomRight;
      }

      CGFloat radius = MIN(background.borderRadius, bgRect.size.height / 2);
      [[UIBezierPath bezierPathWithRoundedRect:bgRect
                             byRoundingCorners:corners
                                   cornerRadii:CGSizeMake(radius, radius)]
          fill];
    }
  }
}

- (void)drawCodeBlocks:(id<EnrichedViewHost>)host
                origin:(CGPoint)origin
      visibleCharRange:(NSRange)visibleCharRange {
  CodeBlockStyle *codeBlockStyle = host.stylesDict[@([CodeBlockStyle getType])];
  if (codeBlockStyle == nullptr) {
    return;
  }

  NSArray<StylePair *> *allCodeBlocks = [codeBlockStyle all:visibleCharRange];
  NSArray<StylePair *> *mergedCodeBlocks =
      [self mergeContiguousStylePairs:allCodeBlocks];
  UIColor *bgColor = [[host.config codeBlockBgColor] colorWithResolvedAlpha];
  CGFloat radius = [host.config codeBlockBorderRadius];
  [bgColor setFill];

  for (StylePair *pair in mergedCodeBlocks) {
    NSRange blockCharacterRange = [pair.rangeValue rangeValue];
    if (blockCharacterRange.length == 0)
      continue;

    NSArray *paragraphs =
        [RangeUtils getSeparateParagraphsRangesIn:host.textView
                                            range:blockCharacterRange];
    if (paragraphs.count == 0)
      continue;

    NSRange firstParagraphRange =
        [((NSValue *)[paragraphs firstObject]) rangeValue];
    NSRange lastParagraphRange =
        [((NSValue *)[paragraphs lastObject]) rangeValue];

    for (NSValue *paragraphValue in paragraphs) {
      NSRange paragraphCharacterRange = [paragraphValue rangeValue];

      BOOL isFirstParagraph =
          NSEqualRanges(paragraphCharacterRange, firstParagraphRange);
      BOOL isLastParagraph =
          NSEqualRanges(paragraphCharacterRange, lastParagraphRange);

      NSRange paragraphGlyphRange =
          [self glyphRangeForCharacterRange:paragraphCharacterRange
                       actualCharacterRange:NULL];

      __block BOOL isFirstLineOfParagraph = YES;

      [self
          enumerateLineFragmentsForGlyphRange:paragraphGlyphRange
                                   usingBlock:^(
                                       CGRect rect, CGRect usedRect,
                                       NSTextContainer *_Nonnull textContainer,
                                       NSRange glyphRange,
                                       BOOL *_Nonnull stop) {
                                     CGRect lineBgRect = rect;
                                     lineBgRect.origin.x = origin.x;
                                     lineBgRect.origin.y += origin.y;
                                     lineBgRect.size.width =
                                         textContainer.size.width;

                                     UIRectCorner cornersForThisLine = 0;

                                     if (isFirstParagraph &&
                                         isFirstLineOfParagraph) {
                                       cornersForThisLine =
                                           UIRectCornerTopLeft |
                                           UIRectCornerTopRight;
                                     }

                                     BOOL isLastLineOfParagraph =
                                         (NSMaxRange(glyphRange) >=
                                          NSMaxRange(paragraphGlyphRange));

                                     if (isLastParagraph &&
                                         isLastLineOfParagraph) {
                                       cornersForThisLine =
                                           cornersForThisLine |
                                           UIRectCornerBottomLeft |
                                           UIRectCornerBottomRight;
                                     }

                                     UIBezierPath *path = [UIBezierPath
                                         bezierPathWithRoundedRect:lineBgRect
                                                 byRoundingCorners:
                                                     cornersForThisLine
                                                       cornerRadii:CGSizeMake(
                                                                       radius,
                                                                       radius)];
                                     [path fill];

                                     isFirstLineOfParagraph = NO;
                                   }];
    }
  }
}

- (NSArray<StylePair *> *)mergeContiguousStylePairs:
    (NSArray<StylePair *> *)pairs {
  if (pairs.count == 0) {
    return @[];
  }

  NSMutableArray<StylePair *> *mergedPairs = [[NSMutableArray alloc] init];
  StylePair *currentPair = pairs[0];
  NSRange currentRange = [currentPair.rangeValue rangeValue];
  for (NSUInteger i = 1; i < pairs.count; i++) {
    StylePair *nextPair = pairs[i];
    NSRange nextRange = [nextPair.rangeValue rangeValue];

    // The Gap Check:
    // NSMaxRange(currentRange) is where the current block ends.
    // nextRange.location is where the next block starts.
    if (NSMaxRange(currentRange) == nextRange.location) {
      // They touch perfectly (no gap). Merge them.
      currentRange.length += nextRange.length;
    } else {
      // There is a gap (indices don't match).
      // 1. Save the finished block.
      StylePair *mergedPair = [[StylePair alloc] init];
      mergedPair.rangeValue = [NSValue valueWithRange:currentRange];
      mergedPair.styleValue = currentPair.styleValue;
      [mergedPairs addObject:mergedPair];

      // 2. Start a brand new block.
      currentPair = nextPair;
      currentRange = nextRange;
    }
  }

  // Add the final block
  StylePair *lastPair = [[StylePair alloc] init];
  lastPair.rangeValue = [NSValue valueWithRange:currentRange];
  lastPair.styleValue = currentPair.styleValue;
  [mergedPairs addObject:lastPair];

  return mergedPairs;
}

- (void)drawBlockQuotes:(id<EnrichedViewHost>)host
                 origin:(CGPoint)origin
       visibleCharRange:(NSRange)visibleCharRange {
  BlockQuoteStyle *bqStyle = host.stylesDict[@([BlockQuoteStyle getType])];
  if (bqStyle == nullptr) {
    return;
  }

  NSArray *allBlockquotes = [bqStyle all:visibleCharRange];

  for (StylePair *pair in allBlockquotes) {
    NSRange paragraphRange = [host.textView.textStorage.string
        paragraphRangeForRange:[pair.rangeValue rangeValue]];
    NSRange paragraphGlyphRange =
        [self glyphRangeForCharacterRange:paragraphRange
                     actualCharacterRange:nullptr];
    [self
        enumerateLineFragmentsForGlyphRange:paragraphGlyphRange
                                 usingBlock:^(
                                     CGRect rect, CGRect usedRect,
                                     NSTextContainer *_Nonnull textContainer,
                                     NSRange glyphRange, BOOL *_Nonnull stop) {
                                   CGFloat paddingLeft = origin.x;
                                   CGFloat paddingTop = origin.y;
                                   CGFloat x = paddingLeft;
                                   CGFloat y = paddingTop + rect.origin.y;
                                   CGFloat width =
                                       [host.config blockquoteBorderWidth];
                                   CGFloat height = rect.size.height;

                                   CGRect lineRect =
                                       CGRectMake(x, y, width, height);
                                   [[host.config blockquoteBorderColor]
                                       setFill];
                                   UIRectFill(lineRect);
                                 }];
  }
}

- (void)drawLists:(id<EnrichedViewHost>)host
              origin:(CGPoint)origin
    visibleCharRange:(NSRange)visibleCharRange {
  UnorderedListStyle *ulStyle =
      host.stylesDict[@([UnorderedListStyle getType])];
  OrderedListStyle *olStyle = host.stylesDict[@([OrderedListStyle getType])];
  CheckboxListStyle *cbStyle = host.stylesDict[@([CheckboxListStyle getType])];

  NSMutableArray *allLists = [[NSMutableArray alloc] init];

  if (ulStyle != nullptr) {
    [allLists addObjectsFromArray:[ulStyle all:visibleCharRange]];
  }
  if (olStyle != nullptr) {
    [allLists addObjectsFromArray:[olStyle all:visibleCharRange]];
  }
  if (cbStyle != nullptr) {
    [allLists addObjectsFromArray:[cbStyle all:visibleCharRange]];
  }

  for (StylePair *pair in allLists) {
    NSParagraphStyle *pStyle = (NSParagraphStyle *)pair.styleValue;
    NSDictionary *markerAttributes = @{
      NSFontAttributeName : [host.config orderedListMarkerFont],
      NSForegroundColorAttributeName : [host.config orderedListMarkerColor]
    };
    CGFloat indent = pStyle.firstLineHeadIndent;
    UIFont *referenceFont = [host.config primaryFont];

    NSArray *paragraphs =
        [RangeUtils getSeparateParagraphsRangesIn:host.textView
                                            range:[pair.rangeValue rangeValue]];

    for (NSValue *paragraph in paragraphs) {
      NSRange paragraphGlyphRange =
          [self glyphRangeForCharacterRange:[paragraph rangeValue]
                       actualCharacterRange:nullptr];

      [self
          enumerateLineFragmentsForGlyphRange:paragraphGlyphRange
                                   usingBlock:^(CGRect rect, CGRect usedRect,
                                                NSTextContainer *container,
                                                NSRange lineGlyphRange,
                                                BOOL *stop) {
                                     NSUInteger charIdx =
                                         [self characterIndexForGlyphAtIndex:
                                                   lineGlyphRange.location];
                                     CGRect textUsedRect = [self
                                         getTextAlignedUsedRect:usedRect
                                                           font:referenceFont];

                                     for (NSTextList *list in pStyle
                                              .textLists) {
                                       NSString *markerFormat =
                                           list.markerFormat;

                                       if ([markerFormat
                                               hasPrefix:
                                                   @"EnrichedAlignment"]) {
                                         continue;
                                       }

                                       if ([markerFormat
                                               isEqualToString:
                                                   @"EnrichedOrderedList"]) {
                                         CGFloat absoluteBaselineY =
                                             origin.y + rect.origin.y +
                                             [self baselineForGlyphAtIndex:
                                                       lineGlyphRange.location
                                                          lineFragmentRect:rect
                                                             textContainer:
                                                                 container];
                                         NSString *marker = [self
                                             getDecimalMarkerForList:host
                                                           charIndex:charIdx];

                                         [self drawDecimal:host
                                                       marker:marker
                                             markerAttributes:markerAttributes
                                                       origin:origin
                                                    baselineY:absoluteBaselineY
                                                       indent:indent];
                                       } else if ([markerFormat
                                                      isEqualToString:
                                                          @"EnrichedUnordered"
                                                          @"Lis"
                                                          @"t"]) {
                                         [self drawBullet:host
                                                   origin:origin
                                                 usedRect:textUsedRect
                                                   indent:indent];

                                       } else if ([markerFormat
                                                      hasPrefix:@"EnrichedChe"
                                                                @"ckbox"]) {
                                         [self drawCheckbox:host
                                               markerFormat:markerFormat
                                                     origin:origin
                                                   usedRect:textUsedRect
                                                     indent:indent];
                                       }
                                     }
                                     // only first line of a list gets its
                                     // marker drawn
                                     *stop = YES;
                                   }];
    }
  }
}

- (NSString *)getDecimalMarkerForList:(id<EnrichedViewHost>)host
                            charIndex:(NSUInteger)index {
  NSString *fullText = host.textView.textStorage.string;
  NSInteger itemNumber = 1;

  NSRange currentParagraph =
      [fullText paragraphRangeForRange:NSMakeRange(index, 0)];
  if (currentParagraph.location > 0) {
    OrderedListStyle *olStyle = host.stylesDict[@([OrderedListStyle getType])];

    NSInteger prevParagraphsCount = 0;
    NSInteger recentParagraphLocation =
        [fullText paragraphRangeForRange:NSMakeRange(
                                             currentParagraph.location - 1, 0)]
            .location;

    // seek for previous lists
    while (true) {
      if ([olStyle detect:NSMakeRange(recentParagraphLocation, 0)]) {
        prevParagraphsCount += 1;

        if (recentParagraphLocation > 0) {
          recentParagraphLocation =
              [fullText
                  paragraphRangeForRange:NSMakeRange(
                                             recentParagraphLocation - 1, 0)]
                  .location;
        } else {
          break;
        }
      } else {
        break;
      }
    }

    itemNumber = prevParagraphsCount + 1;
  }

  return [NSString stringWithFormat:@"%ld.", (long)(itemNumber)];
}

// Returns the baseline of the glyph's line, relative to the line fragment.
- (CGFloat)baselineForGlyphAtIndex:(NSUInteger)glyphIndex
                  lineFragmentRect:(CGRect)lineRect
                     textContainer:(NSTextContainer *)textContainer {
  CGPoint location = [self locationForGlyphAtIndex:glyphIndex];
  NSUInteger charIndex = [self characterIndexForGlyphAtIndex:glyphIndex];
  if (charIndex >= self.textStorage.length) {
    return location.y;
  }

  NSTextAttachment *attachment =
      [self.textStorage attribute:NSAttachmentAttributeName
                          atIndex:charIndex
                   effectiveRange:NULL];
  if (attachment == nil) {
    return location.y;
  }

  CGRect bounds = [attachment attachmentBoundsForTextContainer:textContainer
                                          proposedLineFragment:lineRect
                                                 glyphPosition:location
                                                characterIndex:charIndex];
  // move the point up by the font's descender
  return location.y + bounds.origin.y;
}

// Drops whitespace glyphs from the end of a glyph range, used so a text
// background that wraps doesn't extend past its last visible character.
- (NSRange)trimTrailingWhitespaceFromGlyphRange:(NSRange)glyphRange
                                    textStorage:(NSTextStorage *)textStorage {
  NSCharacterSet *whitespace = [NSCharacterSet whitespaceCharacterSet];
  while (glyphRange.length > 0) {
    NSUInteger charIndex =
        [self characterIndexForGlyphAtIndex:NSMaxRange(glyphRange) - 1];
    if (charIndex >= textStorage.length ||
        ![whitespace characterIsMember:[textStorage.string
                                           characterAtIndex:charIndex]]) {
      break;
    }
    glyphRange.length--;
  }
  return glyphRange;
}

// Returns a usedRect adjusted to cover only the text portion of the line.
// When minimumLineHeight expands the line box, extra space is added at the top
// and text stays at the bottom. This strips that padding so markers align with
// the text, not the full line box.
- (CGRect)getTextAlignedUsedRect:(CGRect)usedRect font:(UIFont *)font {
  if (font && usedRect.size.height > font.lineHeight) {
    CGFloat extraSpace = usedRect.size.height - font.lineHeight;
    usedRect.origin.y += extraSpace;
    usedRect.size.height = font.lineHeight;
  }
  return usedRect;
}

- (void)drawCheckbox:(id<EnrichedViewHost>)host
        markerFormat:(NSString *)markerFormat
              origin:(CGPoint)origin
            usedRect:(CGRect)usedRect
              indent:(CGFloat)indent {
  BOOL isChecked = [markerFormat isEqualToString:@"EnrichedCheckbox1"];

  UIImage *image = isChecked ? host.config.checkboxCheckedImage
                             : host.config.checkboxUncheckedImage;
  CGFloat gapWidth = [host.config checkboxListGapWidth];
  CGFloat configuredBoxSize = [host.config checkboxListBoxSize];

  CGFloat boxSize = MIN(configuredBoxSize, usedRect.size.height);
  CGFloat centerY = CGRectGetMidY(usedRect) + origin.y;
  CGFloat boxX = origin.x + indent - gapWidth - boxSize;
  CGFloat boxY = centerY - boxSize / 2.0;

  [image drawInRect:CGRectMake(boxX, boxY, boxSize, boxSize)];
}

- (void)drawBullet:(id<EnrichedViewHost>)host
            origin:(CGPoint)origin
          usedRect:(CGRect)usedRect
            indent:(CGFloat)indent {
  CGFloat gapWidth = [host.config unorderedListGapWidth];
  CGFloat bulletSize = [host.config unorderedListBulletSize];
  CGFloat bulletX = origin.x + indent - gapWidth - bulletSize / 2;
  CGFloat centerY = CGRectGetMidY(usedRect) + origin.y;

  CGContextRef context = UIGraphicsGetCurrentContext();
  CGContextSaveGState(context);
  {
    [[host.config unorderedListBulletColor] setFill];
    CGContextAddArc(context, bulletX, centerY, bulletSize / 2, 0, 2 * M_PI,
                    YES);
    CGContextFillPath(context);
  }
  CGContextRestoreGState(context);
}

- (void)drawDecimal:(id<EnrichedViewHost>)host
              marker:(NSString *)marker
    markerAttributes:(NSDictionary *)markerAttributes
              origin:(CGPoint)origin
           baselineY:(CGFloat)baselineY
              indent:(CGFloat)indent {
  CGFloat gapWidth = [host.config orderedListGapWidth];
  CGSize markerSize = [marker sizeWithAttributes:markerAttributes];
  CGFloat markerX = origin.x + indent - gapWidth - markerSize.width / 2;
  UIFont *markerFont = markerAttributes[NSFontAttributeName];

  // drawAtPoint draws from the top-left bounding box of the string.
  // (baselineY - ascender) exactly pinpoints the top edge of the text
  CGFloat markerY = baselineY - markerFont.ascender;

  [marker drawAtPoint:CGPointMake(markerX, markerY)
       withAttributes:markerAttributes];
}

@end
