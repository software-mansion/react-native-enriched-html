#pragma once
#include <memory>

namespace facebook::react {
class ContextContainer;

class EnrichedTextInputViewState {
public:
  EnrichedTextInputViewState()
      : forceHeightRecalculationCounter_(0), measurementSnapshot_(nullptr) {}
  EnrichedTextInputViewState(
      int counter, std::shared_ptr<void> snapshot,
      const std::weak_ptr<const ContextContainer> &context)
      : contextContainer(context) {
    forceHeightRecalculationCounter_ = counter;
    measurementSnapshot_ = snapshot;
  }
  int getForceHeightRecalculationCounter() const;
  std::shared_ptr<void> getMeasurementSnapshot() const;

  // Keep the owner available if Fabric remounts this state in a new view.
  std::weak_ptr<const ContextContainer> contextContainer;

private:
  int forceHeightRecalculationCounter_{};
  std::shared_ptr<void> measurementSnapshot_{};
};

} // namespace facebook::react
