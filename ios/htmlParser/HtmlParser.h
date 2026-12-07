#pragma once
#import "interfaces/EnrichedViewHost.h"
#import <UIKit/UIKit.h>

@class EnrichedConfig;

@interface HtmlParser : NSObject
+ (NSString *_Nullable)initiallyProcessHtml:(NSString *_Nonnull)html
                          useHtmlNormalizer:(BOOL)useHtmlNormalizer;
+ (NSArray *_Nonnull)getTextAndStylesFromHtml:(NSString *_Nonnull)fixedHtml
                                       config:(EnrichedConfig *_Nullable)config;
+ (NSArray *_Nonnull)getTextAndStylesFromHtml:(NSString *_Nonnull)fixedHtml
                                       config:(EnrichedConfig *_Nullable)config
                            preserveLinkTypes:(BOOL)preserveLinkTypes;
+ (NSString *_Nonnull)parseToHtmlFromRange:(NSRange)range
                                      host:(id<EnrichedViewHost>)host;
+ (NSString *_Nonnull)parseToHtmlFromRange:(NSRange)range
                                      host:(id<EnrichedViewHost>)host
                         preserveLinkTypes:(BOOL)preserveLinkTypes;
@end
