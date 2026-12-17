#pragma once
#import "CustomStyleData.h"
#import "ImageData.h"
#import "LinkData.h"
#import "MentionParams.h"
#import "StyleBase.h"

@class EnrichedConfig;

#ifdef __cplusplus
namespace facebook::react {
class ContextContainer;
}
#endif

@interface CustomStyle : StyleBase
#ifdef __cplusplus
- (void)attachFontWarningsToContext:
    (const facebook::react::ContextContainer &)context;
#endif
- (void)applyStyleFromDict:(NSDictionary *)dict selectedRange:(NSRange)range;
- (void)setCustomStyleData:(CustomStyleData *)data
                     range:(NSRange)range
                withTyping:(BOOL)withTyping
            withDirtyRange:(BOOL)withDirtyRange;
- (CustomStyleData *_Nullable)getCustomStyleDataInRange:(NSRange)range;
- (CustomStyleData *_Nullable)getStoredCustomStyleDataAt:(NSUInteger)location;
@end

@interface BoldStyle : StyleBase
@end

@interface ItalicStyle : StyleBase
@end

@interface UnderlineStyle : StyleBase
@end

@interface StrikethroughStyle : StyleBase
@end

@interface InlineCodeStyle : StyleBase
@end

@interface LinkStyle : StyleBase
- (void)addLink:(LinkData *)linkData
            range:(NSRange)range
    withSelection:(BOOL)withSelection;
- (LinkData *)getLinkDataAt:(NSUInteger)location;
- (NSRange)getFullLinkRangeAt:(NSUInteger)location;
- (void)handleAutomaticLinks:(NSString *)word inRange:(NSRange)wordRange;
- (void)handleManualLinks:(NSString *)word inRange:(NSRange)wordRange;
- (void)applyLinkMetaWithData:(LinkData *)linkData range:(NSRange)range;
+ (BOOL)fullyMatchesLinkRegexWithConfig:(NSString *)url
                                 config:(EnrichedConfig *)config;
@end

@interface MentionStyle : StyleBase
+ (NSString *)getBackgroundAttributeName;
- (void)addMention:(NSString *)indicator
              text:(NSString *)text
        attributes:(NSString *)attributes;
- (void)addMentionAtRange:(NSRange)range params:(MentionParams *)params;
- (void)startMentionWithIndicator:(NSString *)indicator;
- (void)handleExistingMentions;
- (void)manageMentionEditing;
- (MentionParams *)getMentionParamsAt:(NSUInteger)location;
- (NSRange)getFullMentionRangeAt:(NSUInteger)location;
- (NSValue *)getActiveMentionRange;
- (void)applyMentionMeta:(MentionParams *)params range:(NSRange)range;
@end

@interface HeadingStyleBase : StyleBase
- (CGFloat)getHeadingFontSize;
- (BOOL)isHeadingBold;
- (BOOL)handleNewlinesInRange:(NSRange)range replacementText:(NSString *)text;
@end

@interface H1Style : HeadingStyleBase
@end

@interface H2Style : HeadingStyleBase
@end

@interface H3Style : HeadingStyleBase
@end

@interface H4Style : HeadingStyleBase
@end

@interface H5Style : HeadingStyleBase
@end

@interface H6Style : HeadingStyleBase
@end

@interface UnorderedListStyle : StyleBase
@end

@interface OrderedListStyle : StyleBase
@end

@interface CheckboxListStyle : StyleBase
- (void)toggleWithChecked:(BOOL)checked range:(NSRange)range;
- (void)addWithChecked:(BOOL)checked
                 range:(NSRange)range
            withTyping:(BOOL)withTyping
        withDirtyRange:(BOOL)withDirtyRange;
- (void)toggleCheckedAt:(NSUInteger)location
         withDirtyRange:(BOOL)withDirtyRange;
- (BOOL)getCheckboxStateAt:(NSUInteger)location;
- (BOOL)handleNewlinesInRange:(NSRange)range replacementText:(NSString *)text;
@end

@interface AlignmentStyle : StyleBase
- (void)addAlignment:(NSTextAlignment)alignment
               range:(NSRange)range
          withTyping:(BOOL)withTyping
      withDirtyRange:(BOOL)withDirtyRange;
- (NSString *)getStyleState;
@end

@interface BlockQuoteStyle : StyleBase
@end

@interface CodeBlockStyle : StyleBase
@end

@interface ImageStyle : StyleBase
- (void)addImage:(NSString *)uri width:(CGFloat)width height:(CGFloat)height;
- (void)addImageAtRange:(NSRange)range
              imageData:(ImageData *)imageData
          withSelection:(BOOL)withSelection
         withDirtyRange:(BOOL)withDirtyRange;
- (ImageData *)getImageDataAt:(NSUInteger)location;
@end
