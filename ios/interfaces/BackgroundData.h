#pragma once
#import <UIKit/UIKit.h>

// Attributes for the backgrounds drawn by the layout manager, all holding a
// BackgroundData value. They are used instead of NSBackgroundColorAttributeName
// for more control over the background's bounds and corners.

// Background for paragraph styles, fills whole lines
FOUNDATION_EXPORT NSString *const ParagraphBackgroundAttributeName;
// Background for custom style, separate, so we can mix the other inline
// styles's backgrounds
FOUNDATION_EXPORT NSString *const CustomStyleBackgroundAttributeName;
// Background for inline styles, aside from custom style
FOUNDATION_EXPORT NSString *const InlineBackgroundAttributeName;

@interface BackgroundData : NSObject
@property(nonatomic, strong, readonly) UIColor *color;
@property(nonatomic, readonly) CGFloat borderRadius;

- (instancetype)initWithColor:(UIColor *)color
                 borderRadius:(CGFloat)borderRadius;
@end
