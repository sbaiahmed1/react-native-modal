#pragma once

#include <react/renderer/components/SbaiahmedModalSpec/EventEmitters.h>
#include <react/renderer/components/SbaiahmedModalSpec/Props.h>
#include <react/renderer/components/SbaiahmedModalSpec/ShadowNodes.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>

namespace facebook::react {

/*
 * The shadow node of the layer that shows a modal over the app.
 *
 * The layer sits wherever the modal is declared, but its children are drawn
 * from the top left corner of the window. As a root, it makes React Native
 * measure what is inside it from that corner too. A press, for one, compares
 * the place of a touch with the place React Native measured for the button.
 */
class SbaiahmedModalLayerRootShadowNode final
    : public ConcreteViewShadowNode<
          SbaiahmedModalLayerComponentName,
          SbaiahmedModalLayerProps,
          SbaiahmedModalLayerEventEmitter> {
 public:
  using ConcreteViewShadowNode::ConcreteViewShadowNode;

  static ShadowNodeTraits BaseTraits() {
    auto traits = ConcreteViewShadowNode::BaseTraits();
    traits.set(ShadowNodeTraits::Trait::RootNodeKind);
    return traits;
  }
};

using SbaiahmedModalLayerRootComponentDescriptor =
    ConcreteComponentDescriptor<SbaiahmedModalLayerRootShadowNode>;

} // namespace facebook::react
