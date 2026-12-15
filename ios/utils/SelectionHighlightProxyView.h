#pragma once
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^SelectionRectsChangeBlock)(
    NSArray<UITextSelectionRect *> *oldRects,
    NSArray<UITextSelectionRect *> *newRects);

// Wraps the system selection highlight view of a
// UITextSelectionDisplayInteraction. The system view still draws the highlight,
// the proxy only passes the selection rects through and reports every change.
// While a selection handle is dragged, these rects are the only up-to-date
// selection geometry: UIKit writes the selected range to the text view only
// once the drag ends.
API_AVAILABLE(ios(17.0))
@interface SelectionHighlightProxyView : UIView <UITextSelectionHighlightView>

@property(nonatomic, strong) NSArray<UITextSelectionRect *> *selectionRects;

- (instancetype)initWithWrappedView:
                    (UIView<UITextSelectionHighlightView> *)wrappedView
                           onChange:(SelectionRectsChangeBlock)onChange;

@end

NS_ASSUME_NONNULL_END
