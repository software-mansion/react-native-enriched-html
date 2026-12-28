#import "EnrichedTextTouchHandler.h"
#import "EnrichedTextView.h"
#import "extensions/ColorExtension.h"
#import "interfaces/BackgroundData.h"
#import "interfaces/ImageAttachment.h"
#import "interfaces/LinkData.h"
#import "interfaces/MentionParams.h"
#import "interfaces/MentionStyleProps.h"
#import "interfaces/StyleBase.h"
#import "interfaces/StyleHeaders.h"

@implementation EnrichedTextTouchHandler {
  NSRange _activeRange;
  NSString *_activeAttrKey;
  id _activeValue;
}

- (instancetype)initWithView:(EnrichedTextView *)view {
  if (self = [super init]) {
    _view = view;
  }
  return self;
}

- (void)handleTouchBeganAtPoint:(CGPoint)point {
  NSUInteger charIndex = [self characterIndexAtPoint:point];
  NSRange range;
  NSString *key;
  id value = [self findClickableAt:charIndex range:&range key:&key];
  if (value) {
    _activeRange = range;
    _activeAttrKey = key;
    _activeValue = value;
    [self updateVisualsPressed:YES];
  }
}

- (void)handleTouchEndedAtPoint:(CGPoint)point {
  if (!_activeValue) {
    return;
  }

  NSUInteger charIndex = [self characterIndexAtPoint:point];
  if (NSLocationInRange(charIndex, _activeRange)) {
    [self dispatchEvent];
  }

  [self updateVisualsPressed:NO];
  [self reset];
}

- (void)handleTouchCancelled {
  [self updateVisualsPressed:NO];
  [self reset];
}

- (NSUInteger)characterIndexAtPoint:(CGPoint)point {
  UITextView *tv = self.view.textView;
  NSLayoutManager *lm = tv.layoutManager;
  NSTextContainer *tc = tv.textContainer;

  CGPoint textOffset =
      CGPointMake(tv.textContainerInset.left, tv.textContainerInset.top);
  CGPoint locationInContainer =
      CGPointMake(point.x - textOffset.x, point.y - textOffset.y);

  NSUInteger glyphIndex = [lm glyphIndexForPoint:locationInContainer
                                 inTextContainer:tc];
  CGRect glyphRect = [lm boundingRectForGlyphRange:NSMakeRange(glyphIndex, 1)
                                   inTextContainer:tc];

  if (!CGRectContainsPoint(glyphRect, locationInContainer)) {
    return NSNotFound;
  }
  return [lm characterIndexForGlyphAtIndex:glyphIndex];
}

- (id)findClickableAt:(NSUInteger)idx
                range:(NSRangePointer)range
                  key:(NSString **)key {
  if (idx == NSNotFound || idx >= self.view.textView.textStorage.length)
    return nil;

  NSArray *keys = @[
    @"EnrichedManualLink", @"EnrichedAutomaticLink", @"EnrichedMention",
    @"EnrichedImage"
  ];
  NSTextStorage *textStorage = self.view.textView.textStorage;
  for (NSString *k in keys) {
    // the element's text can be split by other attributes (e.g. fonts), so look
    // for its whole range
    id val = [textStorage attribute:k
                            atIndex:idx
              longestEffectiveRange:range
                            inRange:NSMakeRange(0, textStorage.length)];
    if (val) {
      *key = k;
      return val;
    }
  }
  return nil;
}

- (void)updateVisualsPressed:(BOOL)pressed {
  if ([_activeAttrKey isEqualToString:@"EnrichedImage"]) {
    return;
  }

  if (pressed) {
    UIColor *color = nil;
    BackgroundData *background = nil;

    if ([_activeAttrKey isEqualToString:@"EnrichedMention"]) {
      MentionParams *m = (MentionParams *)_activeValue;
      MentionStyleProps *mProps =
          [self.view.config mentionStylePropsForIndicator:m.indicator];
      color = [mProps pressColor];
      if (mProps.pressBackgroundColor) {
        background = [[BackgroundData alloc]
            initWithColor:[mProps.pressBackgroundColor colorWithResolvedAlpha]
             borderRadius:mProps.borderRadius];
      }
    } else {
      color = [self.view.config linkPressColor];
    }

    NSMutableDictionary *newAttrs = [[NSMutableDictionary alloc] init];
    if (color) {
      newAttrs[NSForegroundColorAttributeName] = color;
      newAttrs[NSUnderlineColorAttributeName] = color;
      newAttrs[NSStrikethroughColorAttributeName] = color;
    }
    if (background) {
      newAttrs[InlineBackgroundAttributeName] = background;
    }

    [self.view.textView.textStorage addAttributes:newAttrs range:_activeRange];
  } else {
    // REVERT using the Style Engine in the View
    for (StyleBase *style in self.view.stylesDict.allValues) {
      NSString *styleKey = [style getKey];
      // If the style key matches exactly (Mentions)
      // OR if both the style and the active key are Link-related
      BOOL isMatch = [styleKey isEqualToString:_activeAttrKey];
      BOOL isLinkMatch = ([_activeAttrKey containsString:@"Link"] &&
                          [styleKey containsString:@"Link"]);

      if (isMatch || isLinkMatch) {
        [style applyStyling:_activeRange];
      }
    }
  }
}

- (void)dispatchEvent {
  if ([_activeAttrKey containsString:@"Link"]) {
    [self.view emitOnLinkPressEvent:((LinkData *)_activeValue).url];
  } else if ([_activeAttrKey isEqualToString:@"EnrichedMention"]) {
    [self.view emitOnMentionPressEvent:(MentionParams *)_activeValue];
  } else if ([_activeAttrKey isEqualToString:@"EnrichedImage"]) {
    NSRange attachmentRange = _activeRange;
    ImageAttachment *attachment =
        [self.view.textView.textStorage attribute:NSAttachmentAttributeName
                                          atIndex:attachmentRange.location
                                   effectiveRange:NULL];
    if ([attachment isKindOfClass:[ImageAttachment class]]) {
      [self.view emitOnImagePressEvent:attachment];
    }
  }
}

- (void)reset {
  _activeValue = nil;
  _activeAttrKey = nil;
  _activeRange = NSMakeRange(0, 0);
}
@end
