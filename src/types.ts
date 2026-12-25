import type { ReactNode } from 'react';
import type {
  ColorValue,
  GestureResponderEvent,
  ImageStyle,
  ModalProps as RNModalProps,
  PanResponderGestureState,
  StyleProp,
  TextStyle,
  ViewProps,
  ViewStyle,
} from 'react-native';

export type Direction = 'up' | 'down' | 'left' | 'right';

export type Orientation =
  | 'portrait'
  | 'portrait-upside-down'
  | 'landscape'
  | 'landscape-left'
  | 'landscape-right';

export type PresentationStyle =
  'fullScreen' | 'pageSheet' | 'formSheet' | 'overFullScreen';

type TransformStyle = {
  perspective?: number;
  /** A CSS-like angle, for example `'45deg'` or `'0.5rad'`. */
  rotate?: string;
  rotateX?: string;
  rotateY?: string;
  rotateZ?: string;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  skewX?: string;
  skewY?: string;
  translateX?: number;
  translateY?: number;
};

/**
 * The style of one keyframe. Transforms are written as plain keys
 * (`translateY: 100`) or as a `transform` array. Opacity and transforms run
 * on the native driver. Any other property, such as `height` or
 * `backgroundColor`, makes the modal animate on the JS thread.
 */
export type AnimatableStyle = Omit<
  ViewStyle & TextStyle & ImageStyle,
  keyof TransformStyle
> &
  TransformStyle;

export type EasingFunction = (value: number) => number;

export type EasingName =
  | 'linear'
  | 'ease'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'ease-in-cubic'
  | 'ease-out-cubic'
  | 'ease-in-out-cubic'
  | 'ease-in-circ'
  | 'ease-out-circ'
  | 'ease-in-out-circ'
  | 'ease-in-expo'
  | 'ease-out-expo'
  | 'ease-in-out-expo'
  | 'ease-in-quad'
  | 'ease-out-quad'
  | 'ease-in-out-quad'
  | 'ease-in-quart'
  | 'ease-out-quart'
  | 'ease-in-out-quart'
  | 'ease-in-quint'
  | 'ease-out-quint'
  | 'ease-in-out-quint'
  | 'ease-in-sine'
  | 'ease-out-sine'
  | 'ease-in-out-sine'
  | 'ease-in-back'
  | 'ease-out-back'
  | 'ease-in-out-back';

/**
 * A custom animation, written as keyframes. Use `from` and `to`, or any
 * number between `0` and `1` as a key for intermediate frames.
 */
export type CustomAnimation = {
  from?: AnimatableStyle;
  to?: AnimatableStyle;
  /** Easing applied to the whole animation. Defaults to `'ease'`. */
  easing?: EasingName | EasingFunction;
  /** Style applied, without animating, while the animation is in use. */
  style?: AnimatableStyle;
  [keyframe: number]: AnimatableStyle;
};

type Side = 'Up' | 'Down' | 'Left' | 'Right';

export type AnimationInName =
  | `slideIn${Side}`
  | 'fadeIn'
  | `fadeIn${Side}`
  | `fadeIn${Side}Big`
  | 'zoomIn'
  | `zoomIn${Side}`
  | 'bounceIn'
  | `bounceIn${Side}`
  | 'flipInX'
  | 'flipInY'
  | 'lightSpeedIn';

export type AnimationOutName =
  | `slideOut${Side}`
  | 'fadeOut'
  | `fadeOut${Side}`
  | `fadeOut${Side}Big`
  | 'zoomOut'
  | `zoomOut${Side}`
  | 'bounceOut'
  | `bounceOut${Side}`
  | 'flipOutX'
  | 'flipOutY'
  | 'lightSpeedOut';

/** Animations that start and end with the content in place. */
export type AttentionAnimationName =
  | 'bounce'
  | 'flash'
  | 'jello'
  | 'pulse'
  | 'rotate'
  | 'rubberBand'
  | 'shake'
  | 'swing'
  | 'tada'
  | 'wobble';

export type AnimationName =
  AnimationInName | AnimationOutName | AttentionAnimationName;

export type SupportedAnimation = AnimationName | CustomAnimation;

/** The names of the two animations of a modal. */
export type Animations = {
  animationIn: string;
  animationOut: string;
};

export type AnimationEvent = (...args: any[]) => void;

export type OnOrientationChange = NonNullable<
  RNModalProps['onOrientationChange']
>;

export type { GestureResponderEvent };

export type OnSwipeCompleteParams = {
  swipingDirection: Direction;
};

export type PropagateSwipe =
  | boolean
  | ((
      event: GestureResponderEvent,
      gestureState: PanResponderGestureState
    ) => boolean);

export type ScrollToParams = { x?: number; y?: number; animated: boolean };

export interface ModalProps extends Omit<ViewProps, 'children' | 'style'> {
  /** Whether the modal is shown. */
  isVisible: boolean;
  children: ReactNode;
  /** Style of the content container. */
  style?: StyleProp<ViewStyle>;

  /** Animation that shows the content. Defaults to `'slideInUp'`. */
  animationIn?: SupportedAnimation;
  /** Duration of `animationIn` in ms. Defaults to `300`. */
  animationInTiming?: number;
  /** Animation that hides the content. Defaults to `'slideOutDown'`. */
  animationOut?: SupportedAnimation;
  /** Duration of `animationOut` in ms. Defaults to `300`. */
  animationOutTiming?: number;
  /**
   * Run animations on the native driver. By default the modal uses it when
   * both animations allow it, and never on web. With `true`, properties the
   * native driver cannot animate are left out.
   */
  useNativeDriver?: boolean;

  /** Render a backdrop behind the content. Defaults to `true`. */
  hasBackdrop?: boolean;
  /** Defaults to `'black'`. */
  backdropColor?: ColorValue;
  /** Opacity of the backdrop once the modal is shown. Defaults to `0.7`. */
  backdropOpacity?: number;
  /** Defaults to `300`. */
  backdropTransitionInTiming?: number;
  /** Defaults to `300`. */
  backdropTransitionOutTiming?: number;
  /**
   * An element rendered in place of the plain backdrop. It fades to
   * `backdropOpacity`, and handles its own presses: `onBackdropPress` is not
   * called.
   */
  customBackdrop?: ReactNode;
  /**
   * Makes the backdrop an accessible button with this label, when
   * `onBackdropPress` is set.
   */
  backdropAccessibilityLabel?: string;
  backdropTestID?: string;

  /**
   * Render in a native `Modal`, above everything else. With `false` the
   * modal renders in place, filling its parent. Defaults to `true`.
   */
  coverScreen?: boolean;
  /**
   * Show the modal in a layer of the library over the whole app, instead of
   * a native modal window. Several modals can then be shown at once, one on
   * top of the other, which a native modal window does not allow on iOS. On
   * Android the modal no longer waits for a window to open. It needs the
   * native code of the library: without it, and with `coverScreen={false}`,
   * the prop changes nothing. Defaults to `false`.
   */
  stackable?: boolean;
  /** Move the content out of the way of the keyboard. Defaults to `false`. */
  avoidKeyboard?: boolean;

  onModalWillShow?: () => void;
  onModalShow?: () => void;
  onModalWillHide?: () => void;
  onModalHide?: () => void;
  onBackdropPress?: () => void;
  /** Called on the Android back button. */
  onBackButtonPress?: () => void;

  /** Directions in which the content can be swiped away. */
  swipeDirection?: Direction | Direction[];
  /** Distance in points after which a swipe completes. Defaults to `100`. */
  swipeThreshold?: number;
  /** Distance in points before a touch becomes a swipe. Defaults to `4`. */
  panResponderThreshold?: number;
  onSwipeStart?: (gestureState: PanResponderGestureState) => void;
  onSwipeMove?: (
    percentageShown: number,
    gestureState: PanResponderGestureState
  ) => void;
  onSwipeComplete?: (
    params: OnSwipeCompleteParams,
    gestureState: PanResponderGestureState
  ) => void;
  onSwipeCancel?: (gestureState: PanResponderGestureState) => void;
  /** @deprecated Use `onSwipeComplete`. */
  onSwipe?: () => void;
  /** Let touches reach the children, for example a `ScrollView`. */
  propagateSwipe?: PropagateSwipe;
  scrollTo?: (params: ScrollToParams) => void;
  scrollOffset?: number;
  scrollOffsetMax?: number;
  scrollHorizontal?: boolean;

  /** Android. Draw under the status bar. Defaults to `false`. */
  statusBarTranslucent?: boolean;
  /** Android. Draw under the navigation bar. */
  navigationBarTranslucent?: boolean;
  hardwareAccelerated?: RNModalProps['hardwareAccelerated'];
  /** iOS. Defaults to `['portrait', 'landscape']`. */
  supportedOrientations?: Orientation[];
  presentationStyle?: PresentationStyle;
  onOrientationChange?: RNModalProps['onOrientationChange'];
  /** iOS. Called when the native modal is dismissed. */
  onDismiss?: () => void;
  /** Called when the native modal is presented. */
  onShow?: RNModalProps['onShow'];

  /**
   * Overrides the window width used for the default margin and for the
   * slide distance. The backdrop always fills its container.
   */
  deviceWidth?: number | null;
  /** Overrides the window height used for the slide distance. */
  deviceHeight?: number | null;

  /**
   * Fade the backdrop on the native driver. Defaults to `true`, except on
   * web, whatever the value of `useNativeDriver`.
   */
  useNativeDriverForBackdrop?: boolean;
  /** @deprecated No effect. It worked around a flicker that is gone. */
  hideModalContentWhileAnimating?: boolean;
}
