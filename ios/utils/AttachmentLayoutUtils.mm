#import "AttachmentLayoutUtils.h"

@implementation AttachmentLayoutUtils

+ (void)handleAttachmentUpdate:(MediaAttachment *)attachment
                      textView:(UITextView *)textView
                 onLayoutBlock:(dispatch_block_t)layoutBlock {
  NSTextStorage *storage = textView.textStorage;
  NSRange fullRange = NSMakeRange(0, storage.length);

  __block NSRange foundRange = NSMakeRange(NSNotFound, 0);

  [storage enumerateAttribute:NSAttachmentAttributeName
                      inRange:fullRange
                      options:0
                   usingBlock:^(id value, NSRange range, BOOL *stop) {
                     if (value == attachment) {
                       foundRange = range;
                       *stop = YES;
                     }
                   }];

  if (foundRange.location == NSNotFound) {
    return;
  }

  [storage edited:NSTextStorageEditedAttributes
               range:foundRange
      changeInLength:0];

  dispatch_async(dispatch_get_main_queue(), layoutBlock);
}

+ (NSMutableDictionary<NSValue *, UIImageView *> *)
    layoutAttachmentsInTextView:(UITextView *)textView
                         config:(EnrichedConfig *)config
                  existingViews:
                      (NSMutableDictionary<NSValue *, UIImageView *> *)
                          attachmentViews {
  NSTextStorage *storage = textView.textStorage;
  NSMutableDictionary<NSValue *, UIImageView *> *activeAttachmentViews =
      [NSMutableDictionary dictionary];

  if (storage.length > 0) {
    // Iterate over the entire text to find ImageAttachments
    [storage enumerateAttribute:NSAttachmentAttributeName
                        inRange:NSMakeRange(0, storage.length)
                        options:0
                     usingBlock:^(id value, NSRange range, BOOL *stop) {
                       if ([value isKindOfClass:[ImageAttachment class]]) {
                         ImageAttachment *attachment = (ImageAttachment *)value;

                         CGRect rect = [self frameForAttachment:attachment
                                                        atRange:range
                                                       textView:textView
                                                         config:config];

                         // Get or Create the UIImageView for this specific
                         // attachment key
                         NSValue *key =
                             [NSValue valueWithNonretainedObject:attachment];
                         UIImageView *imgView = attachmentViews[key];

                         if (!imgView) {
                           // It doesn't exist yet, create it
                           imgView = [[UIImageView alloc] initWithFrame:rect];
                           imgView.contentMode =
                               UIViewContentModeScaleAspectFit;

                           // Add it directly to the TextView
                           [textView addSubview:imgView];
                         }

                         // Update position (in case text moved/scrolled)
                         if (!CGRectEqualToRect(imgView.frame, rect)) {
                           imgView.frame = rect;
                         }

                         // Keep the placeholder tint in sync with the
                         // current font color
                         imgView.tintColor = [config primaryColor];
                         UIImage *targetImage =
                             attachment.storedAnimatedImage ?: attachment.image;

                         // Only set if different to avoid resetting the
                         // animation loop
                         if (imgView.image != targetImage) {
                           imgView.image = targetImage;
                         }

                         // Ensure it is visible on top
                         imgView.hidden = NO;
                         [textView bringSubviewToFront:imgView];

                         activeAttachmentViews[key] = imgView;
                         // Remove from the old map so we know it has been
                         // claimed
                         [attachmentViews removeObjectForKey:key];
                       }
                     }];
  }

  // Everything remaining in attachmentViews is dead or off-screen
  for (UIImageView *danglingView in attachmentViews.allValues) {
    [danglingView removeFromSuperview];
  }

  return activeAttachmentViews;
}

+ (CGRect)frameForAttachment:(ImageAttachment *)attachment
                     atRange:(NSRange)range
                    textView:(UITextView *)textView
                      config:(EnrichedConfig *)config {
  NSLayoutManager *layoutManager = textView.layoutManager;
  NSTextContainer *textContainer = textView.textContainer;
  NSTextStorage *storage = textView.textStorage;

  NSRange glyphRange = [layoutManager glyphRangeForCharacterRange:range
                                             actualCharacterRange:NULL];
  CGRect glyphRect = [layoutManager boundingRectForGlyphRange:glyphRange
                                              inTextContainer:textContainer];

  CGRect lineRect =
      [layoutManager lineFragmentRectForGlyphAtIndex:glyphRange.location
                                      effectiveRange:NULL];
  CGSize attachmentSize = [self clampedSize:attachment.bounds.size
                        forCharacterAtIndex:range.location
                            inTextContainer:textContainer];

  UIFont *font = [storage attribute:NSFontAttributeName
                            atIndex:range.location
                     effectiveRange:NULL];
  if (!font) {
    font = [config primaryFont];
  }

  // Calculate (Baseline Alignment)
  CGFloat targetY =
      CGRectGetMaxY(lineRect) + font.descender - attachmentSize.height;
  CGRect rect =
      CGRectMake(glyphRect.origin.x + textView.textContainerInset.left,
                 targetY + textView.textContainerInset.top,
                 attachmentSize.width, attachmentSize.height);

  return CGRectIntegral(rect);
}

+ (CGSize)clampedSize:(CGSize)size
    forCharacterAtIndex:(NSUInteger)charIndex
        inTextContainer:(NSTextContainer *)textContainer {
  CGFloat maxWidth = [self availableWidthForCharacterAtIndex:charIndex
                                             inTextContainer:textContainer];
  if (size.width > maxWidth && maxWidth > 0) {
    CGFloat scale = maxWidth / size.width;
    return CGSizeMake(maxWidth, size.height * scale);
  }
  return size;
}

+ (CGFloat)availableWidthForCharacterAtIndex:(NSUInteger)charIndex
                             inTextContainer:(NSTextContainer *)textContainer {
  CGFloat width =
      textContainer.size.width - 2 * textContainer.lineFragmentPadding;

  NSTextStorage *storage = textContainer.layoutManager.textStorage;
  if (!storage || charIndex >= storage.length) {
    return width;
  }

  NSParagraphStyle *pStyle = [storage attribute:NSParagraphStyleAttributeName
                                        atIndex:charIndex
                                 effectiveRange:NULL];
  if (!pStyle) {
    return width;
  }

  CGFloat leading = MAX(pStyle.headIndent, pStyle.firstLineHeadIndent);

  return width - leading;
}

@end
