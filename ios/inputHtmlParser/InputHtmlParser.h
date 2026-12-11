#pragma once
#import <UIKit/UIKit.h>

@interface InputHtmlParser : NSObject
- (instancetype _Nonnull)initWithInput:(id _Nonnull)input;
- (void)replaceWholeFromHtml:(NSString *_Nonnull)html;
- (void)replaceWholeFromHtml:(NSString *_Nonnull)html
           preserveLinkTypes:(BOOL)preserveLinkTypes;
- (void)replaceFromHtml:(NSString *_Nonnull)html range:(NSRange)range;
- (void)insertFromHtml:(NSString *_Nonnull)html location:(NSInteger)location;
- (NSString *_Nullable)initiallyProcessHtml:(NSString *_Nonnull)html;
@end
