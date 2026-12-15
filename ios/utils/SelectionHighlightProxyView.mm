#import "SelectionHighlightProxyView.h"

@implementation SelectionHighlightProxyView {
  UIView<UITextSelectionHighlightView> *_wrappedView;
  SelectionRectsChangeBlock _onChange;
}

- (instancetype)initWithWrappedView:
                    (UIView<UITextSelectionHighlightView> *)wrappedView
                           onChange:(SelectionRectsChangeBlock)onChange {
  self = [super initWithFrame:wrappedView.frame];
  if (self) {
    _wrappedView = wrappedView;
    _onChange = [onChange copy];
    _selectionRects = wrappedView.selectionRects ?: @[];
    self.userInteractionEnabled = wrappedView.userInteractionEnabled;

    [_wrappedView removeFromSuperview];
    _wrappedView.frame = self.bounds;
    _wrappedView.autoresizingMask =
        UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self addSubview:_wrappedView];
  }
  return self;
}

- (void)setSelectionRects:(NSArray<UITextSelectionRect *> *)selectionRects {
  NSArray<UITextSelectionRect *> *oldRects = _selectionRects;
  _selectionRects = selectionRects ?: @[];
  _wrappedView.selectionRects = _selectionRects;
  if (_onChange != nil) {
    _onChange(oldRects, _selectionRects);
  }
}

@end
