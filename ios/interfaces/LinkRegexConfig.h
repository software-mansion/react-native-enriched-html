#pragma once
#import <UIKit/UIKit.h>
#import <react/renderer/components/ReactNativeEnrichedSpec/Props.h>

using namespace facebook::react;

@interface LinkRegexConfig : NSObject

@property NSString *pattern;
@property BOOL caseInsensitive;
@property BOOL dotAll;
@property BOOL isDisabled;
@property BOOL isDefault;

- (instancetype)initWithLinkRegexProp:
    (EnrichedTextInputViewLinkRegexStruct)prop;
- (BOOL)isEqualToConfig:(LinkRegexConfig *)otherObj;

@end
