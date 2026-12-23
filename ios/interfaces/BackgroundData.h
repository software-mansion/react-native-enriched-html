#pragma once
#import <UIKit/UIKit.h>

// Attributes for the backgrounds drawn by the layout manager, both holding a
// BackgroundData value. They are used instead of NSBackgroundColorAttributeName
// for more control over the background's bounds and corners.

// Background for inline styles
FOUNDATION_EXPORT NSString *const TextBackgroundAttributeName;
// Background that fills whole lines
FOUNDATION_EXPORT NSString *const LineBackgroundAttributeName;

@interface BackgroundData : NSObject
@property(nonatomic, strong, readonly) UIColor *color;
@property(nonatomic, readonly) CGFloat borderRadius;

- (instancetype)initWithColor:(UIColor *)color
                 borderRadius:(CGFloat)borderRadius;
@end
