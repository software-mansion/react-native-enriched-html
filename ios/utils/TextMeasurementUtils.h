#pragma once
#import <UIKit/UIKit.h>

@interface TextMeasurementUtils : NSObject

+ (CGFloat)heightOfAttributedString:(NSAttributedString *)string
                           maxWidth:(CGFloat)maxWidth
               maximumNumberOfLines:(NSUInteger)maximumNumberOfLines
                      lineBreakMode:(NSLineBreakMode)lineBreakMode;

@end
