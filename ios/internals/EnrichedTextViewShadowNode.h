#pragma once
#include "EnrichedTextViewState.h"
#include "generated/ReactCodegen/ReactNativeEnrichedSpec/EventEmitters.h"
#include "generated/ReactCodegen/ReactNativeEnrichedSpec/Props.h"
#include <jsi/jsi.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>
#include <react/renderer/core/ComponentDescriptor.h>
#include <react/renderer/core/LayoutConstraints.h>

namespace facebook::react {

JSI_EXPORT extern const char EnrichedTextViewComponentName[];

class EnrichedTextViewShadowNode
    : public ConcreteViewShadowNode<
          EnrichedTextViewComponentName, EnrichedTextViewProps,
          EnrichedTextViewEventEmitter, EnrichedTextViewState> {
public:
  using ConcreteViewShadowNode::ConcreteViewShadowNode;
  EnrichedTextViewShadowNode(const ShadowNode &sourceShadowNode,
                             const ShadowNodeFragment &fragment);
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
  static id setupMockTextView_(const Props::Shared &props);
};

} // namespace facebook::react
