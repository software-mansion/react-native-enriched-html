#pragma once
#import <UIKit/UIKit.h>

@interface ImageData : NSObject

@property NSString *uri;
@property CGFloat width;
@property CGFloat height;
// Recreated attachments share this flag. Access it on the main queue.
@property(nonatomic) BOOL didWarnForUnsupportedFormat;

@end
