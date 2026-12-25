#import <React/RCTViewComponentView.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * Shows the content of a modal in a layer over the app, where React Native
 * would present a native modal window. iOS only presents one such window at
 * a time, so two modals cannot be shown together that way.
 *
 * The view itself stays where the modal is declared and draws nothing. Its
 * children go into a view of their own on top of the window.
 */
@interface SbaiahmedModalLayerView : RCTViewComponentView
@end

NS_ASSUME_NONNULL_END
