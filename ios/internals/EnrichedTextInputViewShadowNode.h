#pragma once
#include "EnrichedTextInputViewState.h"
#include "generated/ReactCodegen/ReactNativeEnrichedSpec/EventEmitters.h"
#include "generated/ReactCodegen/ReactNativeEnrichedSpec/Props.h"
#include <jsi/jsi.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>
#include <react/renderer/core/ComponentDescriptor.h>
#include <react/renderer/core/LayoutConstraints.h>

namespace facebook::react {

JSI_EXPORT extern const char EnrichedTextInputViewComponentName[];

/*
 * `ShadowNode` for <EnrichedTextInputView> component.
 */
class EnrichedTextInputViewShadowNode
    : public ConcreteViewShadowNode<
          EnrichedTextInputViewComponentName, EnrichedTextInputViewProps,
          EnrichedTextInputViewEventEmitter, EnrichedTextInputViewState> {
public:
  using ConcreteViewShadowNode::ConcreteViewShadowNode;
  EnrichedTextInputViewShadowNode(const ShadowNodeFragment &fragment,
                                  const ShadowNodeFamily::Shared &family,
                                  ShadowNodeTraits traits);
  EnrichedTextInputViewShadowNode(const ShadowNode &sourceShadowNode,
                                  const ShadowNodeFragment &fragment);
  void dirtyLayoutIfNeeded();
  Size
  measureContent(const LayoutContext &layoutContext,
                 const LayoutConstraints &layoutConstraints) const override;

  static ConcreteStateData
  initialStateData(const Props::Shared &, const ShadowNodeFamily::Shared &,
                   const ComponentDescriptor &descriptor) {
    ConcreteStateData state;
    state.contextContainer = descriptor.getContextContainer();
    return state;
  }

  static ShadowNodeTraits BaseTraits() {
    auto traits = ConcreteViewShadowNode::BaseTraits();
    traits.set(ShadowNodeTraits::Trait::LeafYogaNode);
    traits.set(ShadowNodeTraits::Trait::MeasurableYogaNode);
    return traits;
  }

private:
  int localForceHeightRecalculationCounter_{0};
  static id setupMockTextInputView_(const Props::Shared &props);
};

} // namespace facebook::react
