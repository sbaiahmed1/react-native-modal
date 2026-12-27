import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { ComponentRef, Ref, RefObject } from 'react';
import {
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  findNodeHandle,
  useWindowDimensions,
} from 'react-native';
import type {
  GestureResponderEvent,
  PanResponderGestureState,
} from 'react-native';

import {
  DEFAULT_EASING,
  buildAnimatedStyle,
  needsJSDriver,
  resolveAnimation,
  sameAnimation,
  swipeOutAnimation,
} from './animations';
import type { AnimationKind } from './animations';
import { Layer as WindowLayer } from './Layer';
import type { LayerSizeEvent } from './Layer';
import {
  canPose,
  endNativeSwipeProbe,
  flushNative,
  getNativeDriver,
  hasLayer,
  isNativeProbing,
  isNativeVerified,
  probeNativeSwipe,
  reportUndelivered,
  reportUnwritten,
  syncValue,
  verifyNative,
  whenNativeVerified,
} from './native';
import type { NativeDriver } from './native';
import { encodeProgram, poseStyle, sameProgram, toProgram } from './pose';
import type { PoseProgram } from './pose';
import type {
  Direction,
  ModalProps,
  Orientation,
  SupportedAnimation,
} from './types';

type Phase = 'hidden' | 'entering' | 'visible' | 'exiting';

type State = {
  phase: Phase;
  // Which animation the content follows. An interrupted animation plays
  // backwards, so "in" can also drive an exit, and "out" an entrance.
  kind: AnimationKind;
  // Set when a completed swipe closes the modal: the content leaves in the
  // direction of the swipe instead of playing `animationOut`.
  swipeOut: Direction | null;
};

type Action =
  | { type: 'show' }
  | { type: 'hide'; swipeOut: Direction | null }
  | { type: 'settled' };

const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case 'show':
      if (state.phase === 'hidden') {
        return { phase: 'entering', kind: 'in', swipeOut: null };
      }
      if (state.phase === 'exiting') {
        return { ...state, phase: 'entering' };
      }
      return state;
    case 'hide':
      if (state.phase === 'visible') {
        return { phase: 'exiting', kind: 'out', swipeOut: action.swipeOut };
      }
      if (state.phase === 'entering') {
        return { ...state, phase: 'exiting' };
      }
      return state;
    case 'settled':
      if (state.phase === 'entering') {
        return { ...state, phase: 'visible' };
      }
      if (state.phase === 'exiting') {
        return { ...state, phase: 'hidden' };
      }
      return state;
  }
};

const initState = (isVisible: boolean): State => ({
  phase: isVisible ? 'entering' : 'hidden',
  kind: 'in',
  swipeOut: null,
});

// How many modals of the library are in a native modal window right now. On
// Android such a window is over the window of the app, and a layer is in the
// window of the app: a layer that opened now would be under it.
let nativeModalsShown = 0;

// A modal, for the modals that are declared inside its content. It counts
// how many of them are in a native modal window: those windows are over this
// modal whatever it is shown in, so they say nothing about where it opens.
type Host = {
  parent: Host | null;
  nativeInside: number;
  // What the modals that are shown in place inside it do with the Android
  // back button, the last one to be shown last.
  backInside: Set<() => boolean>;
};
const HostContext = createContext<Host | null>(null);

// The stackable modals whose layer is on screen. The Android back button is
// for the one on top: the last one whose layer came on screen.
type ShownLayer = { opening: number; isVisible: () => boolean };
const shownLayers = new Set<ShownLayer>();
let lastLayerOpening = 0;
const isTopLayer = (layer: ShownLayer) => {
  for (const other of shownLayers) {
    if (other.opening > layer.opening && other.isVisible()) {
      return false;
    }
  }
  return true;
};

// How long to wait for the native modal to report that it is on screen
// before starting the entrance anyway.
const PRESENTATION_TIMEOUT = 150;

// How long after the time a native entrance or exit should take the modal
// stops waiting for it, and puts the content where it should end.
const NATIVE_PLAY_GRACE = 1000;

const DEFAULT_ORIENTATIONS: Orientation[] = ['portrait', 'landscape'];

// An easing as React Native gives it to its native driver: one value per
// frame, 60 times a second.
const FRAME_DURATION = 1000 / 60;
const sampleEasing = (easing: (value: number) => number, duration: number) => {
  const frames: number[] = [];
  const count = Math.round(duration / FRAME_DURATION);
  for (let frame = 0; frame < count; frame++) {
    frames.push(easing(frame / count));
  }
  frames.push(easing(1));
  return frames;
};

// A value that has been driven natively must stay native, so the animated
// values and the driver that runs them are made together.
const createValues = (nativeDriver: boolean, backdropDriver: boolean) => ({
  nativeDriver,
  // The backdrop is a view of its own: it keeps the native driver when the
  // content has to animate on the JS thread.
  backdropDriver,
  // 0 is hidden, 1 is shown.
  progress: new Animated.Value(0),
  backdropProgress: new Animated.Value(0),
  // Dims the backdrop while the content is swiped away. 1 is not dimmed.
  swipeDim: new Animated.Value(1),
  pan: new Animated.ValueXY(),
});

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const swipingDirection = ({ dx, dy }: PanResponderGestureState): Direction => {
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? 'right' : 'left';
  }
  return dy > 0 ? 'down' : 'up';
};

type ContentView = ComponentRef<typeof View>;

type NativeSwipeOptions = Parameters<NativeDriver['begin']>[1];

// A swipe that native code takes part in.
type NativeSwipe = {
  driver: NativeDriver;
  tag: number;
  options: NativeSwipeOptions;
  detach: () => void;
  // Whether native code moves the content. Otherwise JavaScript moves it,
  // and native code only moves a value that nothing shows, to check that
  // its events arrive.
  follows: boolean;
  axis: Animated.Value;
  // The dimming of the backdrop, if native code moves it too.
  dim: Animated.Value | null;
  // What JavaScript would have set at the last move.
  offset: number;
  shown: number;
  // Whether JavaScript has set the values since native code began.
  flushed: boolean;
};

// While native code moves a value, JavaScript listens to it. React Native
// then tells JavaScript where the value is, so that a render during the
// swipe does not put the content back where JavaScript last set it.
const listenTo = (value: Animated.Value | null) => {
  const id = value?.addListener(() => {});
  return () => {
    if (id != null) {
      value?.removeListener(id);
    }
  };
};

// A render during the swipe can still move the content, when it changes the
// size of the content. Native code then sends the position again.
const refreshNativeSwipe = (active: RefObject<NativeSwipe | null>) => {
  const swipe = active.current;
  if (!swipe?.follows || !swipe.flushed) {
    return;
  }
  try {
    swipe.driver.begin(swipe.tag, swipe.options);
  } catch {
    // The swipe ends as usual.
  }
};

// Takes the swipe back from native code, and leaves JavaScript and native
// code with the same values.
const endNativeSwipe = (active: RefObject<NativeSwipe | null>) => {
  const swipe = active.current;
  if (!swipe) {
    return;
  }
  active.current = null;
  let last: ReturnType<NativeDriver['end']> = null;
  try {
    last = swipe.driver.end(swipe.tag);
  } catch {
    // The values below are then the ones of JavaScript.
  }
  // Before any animation starts on the values: an event that arrives later
  // would stop it.
  swipe.detach();
  if (!swipe.follows) {
    endNativeSwipeProbe(last !== null);
    return;
  }
  swipe.axis.setValue(last ? last.offset : swipe.offset);
  swipe.dim?.setValue(last ? last.shown : swipe.shown);
};

const useStableAnimation = (animation: SupportedAnimation) => {
  const [stable, setStable] = useState(animation);
  if (stable === animation) {
    return stable;
  }
  if (sameAnimation(stable, animation)) {
    return stable;
  }
  setStable(animation);
  return animation;
};

// A program built from an inline style is a new object on every render.
// Keeping the first of equal programs keeps the effects that read it quiet.
const useStableProgram = (program: PoseProgram | null) => {
  const [stable, setStable] = useState(program);
  if (sameProgram(stable, program)) {
    return stable;
  }
  setStable(program);
  return program;
};

// The styles of an animation that are neither its opacity nor its
// transform. In an animation that native code plays, none of them moves.
const restOf = (style: { [property: string]: unknown }) => {
  const rest = { ...style };
  delete rest.opacity;
  return rest;
};

export function ReactNativeModal(props: ModalProps) {
  const {
    isVisible,
    children,
    style,
    animationIn: animationInProp = 'slideInUp',
    animationInTiming = 300,
    animationOut: animationOutProp = 'slideOutDown',
    animationOutTiming = 300,
    useNativeDriver,
    hasBackdrop = true,
    backdropColor = 'black',
    backdropOpacity = 0.7,
    backdropTransitionInTiming = 300,
    backdropTransitionOutTiming = 300,
    customBackdrop,
    backdropAccessibilityLabel,
    backdropTestID,
    coverScreen = true,
    stackable = false,
    avoidKeyboard = false,
    onModalWillShow,
    onModalShow,
    onModalWillHide,
    onModalHide,
    onBackdropPress,
    onBackButtonPress,
    swipeDirection,
    swipeThreshold = 100,
    panResponderThreshold = 4,
    onSwipeStart,
    onSwipeMove,
    onSwipeComplete,
    onSwipeCancel,
    onSwipe,
    propagateSwipe = false,
    scrollTo,
    scrollOffset = 0,
    scrollOffsetMax = 0,
    scrollHorizontal = false,
    statusBarTranslucent = false,
    navigationBarTranslucent,
    hardwareAccelerated,
    supportedOrientations = DEFAULT_ORIENTATIONS,
    presentationStyle,
    onOrientationChange,
    onDismiss,
    onShow,
    deviceWidth,
    deviceHeight,
    testID,
    useNativeDriverForBackdrop,
    // Deprecated and without effect: kept out of the props of the view.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    hideModalContentWhileAnimating: _hideModalContentWhileAnimating,
    ...viewProps
  } = props;

  const window = useWindowDimensions();
  const width = deviceWidth || window.width;
  const height = deviceHeight || window.height;

  const [state, dispatch] = useReducer(reducer, isVisible, initState);
  const { phase, kind, swipeOut } = state;

  // An animation written inline is a new object on every render. Keeping
  // the first of equal objects saves compiling it again, and rebuilding the
  // animated style while it plays.
  const animationIn = useStableAnimation(animationInProp);
  const animationOut = useStableAnimation(animationOutProp);

  // The native driver runs the animations unless one of them changes a
  // property it cannot animate.
  const needsJS = useMemo(
    () => needsJSDriver(animationIn) || needsJSDriver(animationOut),
    [animationIn, animationOut]
  );
  const wantsNativeDriver =
    useNativeDriver ?? (Platform.OS !== 'web' && !needsJS);
  // The backdrop only fades, which the native driver always handles.
  const wantsBackdropDriver =
    useNativeDriverForBackdrop ?? Platform.OS !== 'web';
  const [values, setValues] = useState(() =>
    createValues(wantsNativeDriver, wantsBackdropDriver)
  );
  // The drivers can only change while nothing is on screen.
  if (
    phase === 'hidden' &&
    (values.nativeDriver !== wantsNativeDriver ||
      values.backdropDriver !== wantsBackdropDriver)
  ) {
    setValues(createValues(wantsNativeDriver, wantsBackdropDriver));
  }
  const {
    nativeDriver,
    backdropDriver,
    progress,
    backdropProgress,
    swipeDim,
    pan,
  } = values;
  const hidden = phase === 'hidden';

  // With `stackable`, the modal is shown in a layer of the library over the
  // app, where React Native would open a native modal window. iOS only shows
  // one such window at a time. Like the drivers, this can only change while
  // nothing of the modal is on screen.
  const wantsLayer =
    stackable &&
    coverScreen &&
    WindowLayer !== null &&
    hasLayer() &&
    // Under a native modal window on Android, a layer would not be seen. The
    // modal opens in a native window of its own there, as without the prop.
    !(Platform.OS === 'android' && nativeModalsShown > 0);
  const [layered, setLayered] = useState(wantsLayer);
  if (hidden && layered !== wantsLayer) {
    setLayered(wantsLayer);
  }
  const inNativeModal = coverScreen && !layered && !hidden;
  const parentHost = useContext(HostContext);
  const [host] = useState<Host>(() => ({
    parent: parentHost,
    nativeInside: 0,
    backInside: new Set(),
  }));
  // A layout effect: a modal that opens in the same update, after this one
  // in the tree, sees the count in its own layout effect below.
  useLayoutEffect(() => {
    if (!inNativeModal) {
      return;
    }
    nativeModalsShown += 1;
    for (let above = parentHost; above; above = above.parent) {
      above.nativeInside += 1;
    }
    return () => {
      nativeModalsShown -= 1;
      for (let above = parentHost; above; above = above.parent) {
        above.nativeInside -= 1;
      }
    };
  }, [inNativeModal, parentHost]);
  // The size of the area that the layer covers, once native code has said.
  const [layerSize, setLayerSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  // A modal without the prop can open in the same update as this one. If it
  // comes before this one in the tree, its window opens under this modal,
  // so this modal needs a window of its own too: its layer would be under
  // that window. A modal that comes after this one is over it, layer or
  // not, and so is one that is declared inside this one.
  //
  // Only before the layer is on screen: nothing of it is shown yet, so it
  // can still change. React runs this again when it shows a screen that it
  // had hidden, and a modal that is on screen stays as it is.
  useLayoutEffect(() => {
    if (
      !hidden &&
      layered &&
      layerSize === null &&
      Platform.OS === 'android' &&
      nativeModalsShown - host.nativeInside > 0
    ) {
      setLayered(false);
    }
  }, [hidden, layered, layerSize, host]);
  // Each opening has a new layer, which says its size again. The app can
  // have turned in between.
  if (hidden && layerSize !== null) {
    setLayerSize(null);
  }
  // Whether the layer has left the screen while the modal is shown. It
  // leaves with the screen that the modal is declared in, when a navigator
  // takes that screen off the display.
  const [layerAway, setLayerAway] = useState(false);
  if (hidden && layerAway) {
    setLayerAway(false);
  }

  // What is around the content. When it changes while the modal is shown,
  // React makes a new view for the content, and whatever follows that view
  // has to follow the new one.
  const contentHost = `${avoidKeyboard}/${coverScreen}/${layered}`;

  // The gesture handlers and the animation callbacks outlive a render, so
  // they read the current props and state from here.
  const latest = useRef({
    native: null as NativeDriver | null,
    program: null as PoseProgram | null,
    layered: false,
    onShow,
    onDismiss,
    isVisible,
    phase,
    values,
    width,
    height,
    animationInTiming,
    animationOutTiming,
    backdropTransitionInTiming,
    backdropTransitionOutTiming,
    coverScreen,
    onModalWillShow,
    onModalShow,
    onModalWillHide,
    onModalHide,
    onBackButtonPress,
    swipeDirection,
    swipeThreshold,
    panResponderThreshold,
    onSwipeStart,
    onSwipeMove,
    onSwipeComplete,
    onSwipeCancel,
    onSwipe,
    propagateSwipe,
    scrollTo,
    scrollOffset,
    scrollOffsetMax,
    scrollHorizontal,
  });
  useLayoutEffect(() => {
    latest.current = {
      native: nativeSwipe,
      program,
      layered,
      onShow,
      onDismiss,
      isVisible,
      phase,
      values,
      width,
      height,
      animationInTiming,
      animationOutTiming,
      backdropTransitionInTiming,
      backdropTransitionOutTiming,
      coverScreen,
      onModalWillShow,
      onModalShow,
      onModalWillHide,
      onModalHide,
      onBackButtonPress,
      swipeDirection,
      swipeThreshold,
      panResponderThreshold,
      onSwipeStart,
      onSwipeMove,
      onSwipeComplete,
      onSwipeCancel,
      onSwipe,
      propagateSwipe,
      scrollTo,
      scrollOffset,
      scrollOffsetMax,
      scrollHorizontal,
    };
  });

  const resolved = useMemo(
    () =>
      resolveAnimation(
        kind === 'in'
          ? animationIn
          : swipeOut
            ? swipeOutAnimation(swipeOut)
            : animationOut,
        kind,
        { width, height }
      ),
    [kind, swipeOut, animationIn, animationOut, width, height]
  );
  const animatedStyle = useMemo(
    () =>
      // Nothing is rendered while hidden, and the driver may be changing.
      hidden
        ? { style: {}, transform: [] }
        : buildAnimatedStyle(progress, resolved, kind, nativeDriver),
    [hidden, progress, resolved, kind, nativeDriver]
  );
  const easing = useRef(resolved.easing);
  useLayoutEffect(() => {
    easing.current = resolved.easing;
  });

  // The direction of a swipe that just completed, kept until the owner
  // answers `onSwipeComplete` by hiding the modal.
  const completedSwipe = useRef<Direction | null>(null);

  // The native code of the modal, when the app has it. It plays the entrance
  // and the exit, and follows a swipe once JavaScript has claimed the touch.
  // It needs the native driver, and like the drivers it can only change
  // while nothing is on screen.
  const wantsNative =
    wantsNativeDriver && Platform.OS !== 'web' ? getNativeDriver() : null;
  const [native, setNative] = useState(wantsNative);
  if (hidden && native !== wantsNative) {
    setNative(wantsNative);
  }
  // The backdrop fades with the content, so both have to be native.
  const nativeTimeline = native && backdropDriver ? native : null;
  const nativeSwipe = swipeDirection ? native : null;

  // Native code can also place the content itself: it works out the opacity
  // and the transform on every frame, instead of moving a value that React
  // Native's Animated turns into a style. Only one of them may set the
  // transform of a view, so the offset of a swipe then moves to the view
  // around the content. Like the drivers, this is chosen while nothing is on
  // screen.
  const wantsEngine =
    nativeTimeline && canPose(nativeTimeline) ? nativeTimeline : null;
  const [engine, setEngine] = useState(wantsEngine);
  if (hidden && engine !== wantsEngine) {
    setEngine(wantsEngine);
  }
  // Set when native code could not place the content of this opening.
  const [poseOff, setPoseOff] = useState(false);
  if (hidden && poseOff) {
    setPoseOff(false);
  }
  const { transform: userTransform, ...userStyle } =
    StyleSheet.flatten(style) ?? {};
  // What native code plays. It is null for an animation that it cannot play,
  // such as one that changes a color: Animated then plays that one.
  const program = useStableProgram(
    engine && !poseOff && !hidden
      ? toProgram(resolved, kind, userTransform, userStyle.opacity)
      : null
  );
  const posed = program !== null;
  const contentView = useRef<ContentView | null>(null);
  const backdropView = useRef<ContentView | null>(null);
  // The tag of the content, while its values follow the native timeline.
  const timelineTag = useRef<number | null>(null);
  // Whether native code plays the entrance and the exit of this opening.
  const plays = useRef<'native' | 'javascript' | null>(null);
  // The entrance or the exit that native code is playing with a program:
  // its phase, where it ends, and the program that native code has.
  const nativePlay = useRef<{
    phase: Phase;
    to: number;
    program: PoseProgram;
  } | null>(null);
  const activeNativeSwipe = useRef<NativeSwipe | null>(null);
  // The content only gets this ref for native code. It keeps the ref that
  // the owner may have given.
  const ownerRef = (viewProps as { ref?: Ref<ContentView> }).ref;
  const setContentView = useCallback(
    (view: ContentView | null) => {
      contentView.current = view;
      if (typeof ownerRef === 'function') {
        const cleanup = ownerRef(view);
        return typeof cleanup === 'function'
          ? () => {
              contentView.current = null;
              cleanup();
            }
          : undefined;
      }
      if (ownerRef) {
        (ownerRef as { current: ContentView | null }).current = view;
      }
      return undefined;
    },
    [ownerRef]
  );
  useLayoutEffect(() => {
    refreshNativeSwipe(activeNativeSwipe);
  });

  // Checks, once per app, that native code can move animated values.
  useEffect(() => {
    if (native) {
      verifyNative();
    }
  }, [native]);

  // Native code moves the progress of the content and of the backdrop
  // through an event. A layout effect, so that it runs before the effect
  // that starts the entrance.
  useLayoutEffect(() => {
    const view = contentView.current;
    if (!nativeTimeline || hidden || !view) {
      return;
    }
    const tag = findNodeHandle(view);
    if (tag == null) {
      return;
    }
    const attached = Animated.attachNativeEvent(
      view,
      nativeTimeline.progressEvent,
      [
        {
          nativeEvent: {
            progress,
            backdrop: backdropProgress,
            sync: syncValue(),
          },
        },
      ],
      undefined
    );
    flushNative();
    timelineTag.current = tag;
    return () => {
      timelineTag.current = null;
      nativeTimeline.stop(tag, true);
      attached.detach();
    };
  }, [nativeTimeline, hidden, progress, backdropProgress, contentHost]);

  useEffect(() => {
    if (isVisible) {
      dispatch({ type: 'show' });
    } else {
      dispatch({ type: 'hide', swipeOut: completedSwipe.current });
    }
    completedSwipe.current = null;
  }, [isVisible]);

  // The last phase whose callback was called. It keeps a callback from being
  // called twice when React runs an effect again.
  const announced = useRef<Phase>('hidden');
  // An estimate of where `progress` is, to shorten an interrupted animation
  // in proportion to the distance left.
  const motion = useRef({
    from: 0,
    to: 0,
    startedAt: 0,
    duration: 0,
    // Whether native code played it, and knows when it began to move.
    native: false,
  });
  // Counts up when the check of native code comes back while an entrance
  // waits for it: the effect that starts the entrance then runs again.
  const [verifiedSince, setVerifiedSince] = useState(0);
  // Whether this opening is shown in a layer. The owner can take
  // `stackable` away while the modal is shown: it stays in its layer until
  // it is hidden, and the layer is then what says that it is gone.
  const shownInLayer = useRef(false);
  // This modal among the stackable modals on screen. Its place is the one
  // its layer took when it came on screen: native code stacks the layers in
  // that order, and keeps it when a screen leaves and comes back.
  const shownLayer = useRef<ShownLayer>({
    opening: 0,
    isVisible: () => latest.current.isVisible,
  });
  // Whether the native modal is on screen, and what to run once it is.
  const presented = useRef(false);
  const whenPresented = useRef<(() => void) | null>(null);
  // When the entrance began to wait for the native modal to be on screen.
  const waitingSince = useRef<number | null>(null);

  // Native code says that the layer is on screen, and how large the area
  // that it covers is. The first time, this is what `onShow` is for a
  // native modal.
  const onLayerSize = useCallback((event: LayerSizeEvent) => {
    const { width: layerWidth, height: layerHeight } = event.nativeEvent;
    // Native code says 0 by 0 when the layer leaves the screen.
    if (layerWidth <= 0 || layerHeight <= 0) {
      setLayerAway(true);
      return;
    }
    setLayerAway(false);
    setLayerSize((size) =>
      size && size.width === layerWidth && size.height === layerHeight
        ? size
        : { width: layerWidth, height: layerHeight }
    );
    if (!presented.current) {
      presented.current = true;
      shownLayer.current.opening = ++lastLayerOpening;
      whenPresented.current?.();
      // The event of a native modal carries nothing. This one has the size.
      latest.current.onShow?.(
        event as unknown as Parameters<NonNullable<ModalProps['onShow']>>[0]
      );
    }
  }, []);

  useEffect(() => {
    const changed = announced.current !== phase;
    announced.current = phase;
    if (phase !== 'hidden') {
      shownInLayer.current = latest.current.layered;
    }

    if (phase === 'visible') {
      waitingSince.current = null;
      if (changed) {
        latest.current.onModalShow?.();
      }
      return;
    }
    if (phase === 'hidden') {
      waitingSince.current = null;
      presented.current = false;
      plays.current = null;
      // The next opening starts from nothing: native code has forgotten the
      // content that was removed, and its time with it.
      motion.current = {
        from: 0,
        to: 0,
        startedAt: 0,
        duration: 0,
        native: false,
      };
      endNativeSwipe(activeNativeSwipe);
      pan.setValue({ x: 0, y: 0 });
      swipeDim.setValue(1);
      if (changed) {
        latest.current.onModalHide?.();
        // React Native calls this for its native modal, on iOS only.
        if (shownInLayer.current && Platform.OS === 'ios') {
          latest.current.onDismiss?.();
        }
      }
      shownInLayer.current = false;
      return;
    }

    const entering = phase === 'entering';
    if (changed) {
      if (entering) {
        latest.current.onModalWillShow?.();
      } else {
        latest.current.onModalWillHide?.();
      }
    }

    let cancelled = false;
    let animation: Animated.CompositeAnimation | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    // Set while the entrance waits to know whether native code works.
    let stopWaitingForCheck: (() => void) | null = null;

    // The end of the entrance or of the exit. After an exit, the values of
    // a swipe go back to rest here, while the content is still there. When
    // a view goes away, React Native reads its native values and writes
    // them into JavaScript a moment later: values set back after that would
    // get the end of the swipe again, and the modal would open there.
    const settled = () => {
      if (!entering) {
        endNativeSwipe(activeNativeSwipe);
        pan.setValue({ x: 0, y: 0 });
        swipeDim.setValue(1);
      }
      dispatch({ type: 'settled' });
    };

    // How far to go, and for how long. An interrupted animation is shorter,
    // in proportion to the time the one before it ran.
    const plan = (elapsedMs: number, playedNatively: boolean) => {
      const last = motion.current;
      const elapsed =
        last.duration > 0 ? clamp01(elapsedMs / last.duration) : 1;
      const from = last.from + (last.to - last.from) * elapsed;
      const to = entering ? 1 : 0;
      const distance = Math.abs(to - from);
      const options = latest.current;
      const duration =
        distance *
        (entering ? options.animationInTiming : options.animationOutTiming);
      const backdropDuration =
        distance *
        (entering
          ? options.backdropTransitionInTiming
          : options.backdropTransitionOutTiming);
      motion.current = {
        from,
        to,
        startedAt: Date.now(),
        duration,
        native: playedNatively,
      };
      return { to, duration, backdropDuration };
    };

    const start = () => {
      if (cancelled || animation) {
        return;
      }
      // JavaScript plays this opening, whatever the check says later.
      if (plays.current === null) {
        plays.current = 'javascript';
      }
      stopWaitingForCheck?.();
      whenPresented.current = null;
      if (timeout) {
        clearTimeout(timeout);
      }

      const { to, duration, backdropDuration } = plan(
        Date.now() - motion.current.startedAt,
        false
      );
      animation = Animated.parallel([
        Animated.timing(progress, {
          toValue: to,
          duration,
          easing: easing.current,
          useNativeDriver: nativeDriver,
        }),
        Animated.timing(backdropProgress, {
          toValue: to,
          duration: backdropDuration,
          easing: DEFAULT_EASING,
          useNativeDriver: backdropDriver,
        }),
      ]);
      animation.start(({ finished }) => {
        if (finished && !cancelled) {
          settled();
        }
      });
    };

    // Presenting the native modal takes a few frames. Starting the entrance
    // before it is on screen would skip the beginning of the animation.
    const waits =
      entering &&
      latest.current.coverScreen &&
      Platform.OS !== 'web' &&
      !presented.current;
    // The wait has one deadline. This effect can run again while the
    // entrance waits, when the check of native code comes back for one:
    // what is left of the wait goes on, and it does not start over.
    if (!waits) {
      waitingSince.current = null;
    } else if (waitingSince.current === null) {
      waitingSince.current = Date.now();
    }
    const waitLeft =
      waitingSince.current === null
        ? 0
        : Math.max(
            0,
            PRESENTATION_TIMEOUT - (Date.now() - waitingSince.current)
          );

    // Native code plays the whole of an opening, or none of it: it only
    // knows where the content is if it put it there.
    const tag = timelineTag.current;
    // The modal checks once per app that native code works. A modal that is
    // shown from the start can open before the check comes back. While its
    // entrance waits for the modal to be on screen, the choice waits too:
    // if the check comes back first, native code plays the entrance. The
    // entrance never waits for the check.
    const undecided =
      plays.current === null &&
      nativeTimeline !== null &&
      tag != null &&
      waits &&
      isNativeProbing();
    if (plays.current === null && !undecided) {
      plays.current =
        nativeTimeline && tag != null && isNativeVerified()
          ? 'native'
          : 'javascript';
    }
    if (undecided) {
      stopWaitingForCheck = whenNativeVerified(() =>
        setVerifiedSince((count) => count + 1)
      );
    }
    const timeline =
      plays.current === 'native' && tag != null ? nativeTimeline : null;

    if (posed && !(timeline && tag != null)) {
      // Native code does not play this opening after all. The content gets
      // its animated style back, and this effect runs again.
      setPoseOff(true);
    } else if (timeline && tag != null) {
      // Native code waits for the modal to be on screen by itself, starts,
      // and ends without waiting for JavaScript.
      const last = motion.current;
      // Native code knows when the play before this one began to move. If
      // it has forgotten the view, the clock of JavaScript is the next best.
      const moving = last.native ? timeline.elapsed(tag) : null;
      const { to, duration, backdropDuration } = plan(
        moving ?? Date.now() - last.startedAt,
        true
      );
      let ended = false;
      const played = posed ? latest.current.program : null;
      nativePlay.current = played ? { phase, to, program: played } : null;
      const settle = () => {
        ended = true;
        nativePlay.current = null;
        if (watchdog) {
          clearTimeout(watchdog);
          watchdog = null;
        }
        // JavaScript learns where native code left the values.
        progress.setValue(to);
        backdropProgress.setValue(to);
        settled();
      };
      timeline.play(
        tag,
        {
          from: entering ? 0 : 1,
          to,
          duration,
          frames: sampleEasing(easing.current, duration),
          backdropDuration,
          backdropFrames: sampleEasing(DEFAULT_EASING, backdropDuration),
          wait: waits ? waitLeft : null,
          program: played ? encodeProgram(played) : null,
          backdropTag: posed
            ? (findNodeHandle(backdropView.current) ?? null)
            : null,
        },
        (result) => {
          if (cancelled || ended) {
            return;
          }
          if (result === 'finished') {
            settle();
          } else if (result === 'undelivered' || result === 'unwritten') {
            ended = true;
            nativePlay.current = null;
            if (watchdog) {
              clearTimeout(watchdog);
              watchdog = null;
            }
            if (result === 'undelivered') {
              // Nothing moved: JavaScript animates this opening after all.
              reportUndelivered();
              plays.current = 'javascript';
              // The time that native code spent trying is no part of the
              // animation: it starts from where the content still is.
              const at = motion.current.from;
              motion.current = {
                from: at,
                to: at,
                startedAt: Date.now(),
                duration: 0,
                native: false,
              };
            } else {
              // Native code still keeps the time. Animated places the
              // content.
              reportUnwritten();
            }
            if (posed) {
              // The content gets its animated style back, and this effect
              // runs again.
              setPoseOff(true);
            } else {
              start();
            }
          }
        }
      );
      // If native code never answers, the modal still ends where it should.
      watchdog = setTimeout(
        () => {
          if (!cancelled && !ended) {
            timeline.stop(tag, false);
            settle();
          }
        },
        Math.max(duration, backdropDuration) + waitLeft + NATIVE_PLAY_GRACE
      );
    } else if (waits) {
      whenPresented.current = start;
      timeout = setTimeout(start, waitLeft);
    } else {
      start();
    }

    return () => {
      cancelled = true;
      nativePlay.current = null;
      whenPresented.current = null;
      stopWaitingForCheck?.();
      if (timeout) {
        clearTimeout(timeout);
      }
      if (watchdog) {
        clearTimeout(watchdog);
        watchdog = null;
      }
      if (timeline && tag != null) {
        timeline.stop(tag, false);
      }
      animation?.stop();
    };
  }, [
    phase,
    nativeDriver,
    backdropDriver,
    nativeTimeline,
    posed,
    progress,
    backdropProgress,
    pan,
    swipeDim,
    contentHost,
    verifiedSince,
  ]);

  // A change of the owner's style, or of the size of the window, changes
  // where the content goes. Native code is the one that places it.
  useLayoutEffect(() => {
    const tag = timelineTag.current;
    if (!engine || !program || tag == null) {
      return;
    }
    if (phase === 'visible') {
      engine.pose(tag, encodeProgram(program), 1);
      return;
    }
    // An entrance or an exit that native code is playing goes on with the
    // new program, from where it is. A play of another phase is about to be
    // replaced, and the play that replaces it takes the new program itself.
    const playing = nativePlay.current;
    if (playing && playing.phase === phase && playing.program !== program) {
      playing.program = program;
      // If the play has just ended, the content is where it ends.
      engine.pose(tag, encodeProgram(program), playing.to);
    }
  }, [phase, engine, program]);

  // A modal that is removed while it is shown cannot animate out, but its
  // owner still learns that it is gone.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (announced.current === 'hidden') {
        return;
      }
      // Deferred, so that an effect React runs again does not count.
      setTimeout(() => {
        if (!mounted.current) {
          latest.current.onModalHide?.();
        }
      }, 0);
    };
  }, []);

  // The native modal reports the back button itself. In place and in a
  // layer, listen for it.
  // A layer that is not on screen does not take the press, which belongs to
  // what is shown: one that has left with its screen, or one that never
  // came, in a screen that is not shown.
  const listensToBack =
    (!coverScreen || (layered && layerSize !== null && !layerAway)) &&
    phase !== 'hidden' &&
    Platform.OS !== 'web';
  useEffect(() => {
    if (!listensToBack) {
      return;
    }
    const layer = layered ? shownLayer.current : null;
    if (layer) {
      shownLayers.add(layer);
    }
    // What this modal does with the press, when it has something to do.
    const answer = () => {
      const handler = latest.current.onBackButtonPress;
      if (!handler || !latest.current.isVisible) {
        return false;
      }
      handler();
      return true;
    };
    // A modal that is shown in place inside a stackable modal can listen
    // before the layer of that modal is on screen. React Native then asks
    // the layer first, and the layer passes the press on.
    if (!layer) {
      for (let above = parentHost; above; above = above.parent) {
        above.backInside.add(answer);
      }
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!layer) {
          return answer();
        }
        // React Native asks the modal that listened last first. After a
        // screen came back, that is not always the one on top.
        if (!latest.current.isVisible || !isTopLayer(layer)) {
          return false;
        }
        for (const inside of [...host.backInside].reverse()) {
          if (inside()) {
            return true;
          }
        }
        // The window of a native modal takes the press whatever the modal
        // does with it. So does the layer on top: the press is not for
        // what is under it.
        latest.current.onBackButtonPress?.();
        return true;
      }
    );
    return () => {
      if (layer) {
        shownLayers.delete(layer);
      } else {
        for (let above = parentHost; above; above = above.parent) {
          above.backInside.delete(answer);
        }
      }
      subscription.remove();
    };
  }, [listensToBack, layered, parentHost, host]);

  // Native code watches the touches on the content from before a swipe
  // starts: it cannot join a touch that is already down.
  useEffect(() => {
    if (!nativeSwipe || hidden) {
      return;
    }
    const tag = findNodeHandle(contentView.current);
    if (tag == null) {
      return;
    }
    nativeSwipe.watch(tag);
    return () => {
      endNativeSwipe(activeNativeSwipe);
      nativeSwipe.unwatch(tag);
    };
  }, [nativeSwipe, hidden, contentHost]);

  const [panResponder] = useState(() => {
    let direction: Direction | null = null;
    // Whether native code was asked to follow the touch that is down.
    let asked = false;

    const allows = (candidate: Direction) => {
      const allowed = latest.current.swipeDirection;
      return Array.isArray(allowed)
        ? allowed.includes(candidate)
        : allowed === candidate;
    };

    // Whether the finger is still on the side of the start point that the
    // swipe began towards, and that side is one the modal can be swiped to.
    const isAllowed = ({ dx, dy }: PanResponderGestureState) => {
      switch (direction) {
        case 'up':
          return allows('up') && dy < 0;
        case 'down':
          return allows('down') && dy > 0;
        case 'left':
          return allows('left') && dx < 0;
        case 'right':
          return allows('right') && dx > 0;
        default:
          return false;
      }
    };

    const distance = ({ dx, dy }: PanResponderGestureState) => {
      switch (direction) {
        case 'up':
          return -dy;
        case 'down':
          return dy;
        case 'left':
          return -dx;
        case 'right':
          return dx;
        default:
          return 0;
      }
    };

    // The share of the way to the edge of the screen that was swiped.
    const travelled = ({ moveX, moveY, x0, y0 }: PanResponderGestureState) => {
      const options = latest.current;
      switch (direction) {
        case 'up':
          return y0 > 0 ? 1 - moveY / y0 : 0;
        case 'down':
          return (moveY - y0) / Math.max(1, options.height - y0);
        case 'left':
          return x0 > 0 ? 1 - moveX / x0 : 0;
        case 'right':
          return (moveX - x0) / Math.max(1, options.width - x0);
        default:
          return 0;
      }
    };

    const propagates = (
      event: GestureResponderEvent,
      gestureState: PanResponderGestureState
    ) => {
      const { propagateSwipe: propagate } = latest.current;
      return typeof propagate === 'function'
        ? propagate(event, gestureState)
        : propagate;
    };

    // Asks native code to follow the touch. It writes the same numbers as
    // JavaScript would, to the same values, without waiting for JavaScript.
    const startNativeSwipe = (
      event: GestureResponderEvent,
      gestureState: PanResponderGestureState,
      axis: Animated.Value
    ) => {
      const options = latest.current;
      // The driver of this opening, unless it was turned off since.
      const driver =
        options.native && options.native === getNativeDriver()
          ? options.native
          : null;
      const view = contentView.current;
      if (
        !driver ||
        !view ||
        !direction ||
        !options.values.nativeDriver ||
        gestureState.numberActiveTouches !== 1
      ) {
        return;
      }
      let tag: number | null = null;
      let began = false;
      try {
        tag = findNodeHandle(view) ?? null;
        const swipeOptions: NativeSwipeOptions = {
          direction,
          x0: gestureState.x0,
          y0: gestureState.y0,
          width: options.width,
          height: options.height,
          timestamp: event.nativeEvent.timestamp,
        };
        if (tag == null || !driver.begin(tag, swipeOptions)) {
          return;
        }
        began = true;
        const follows = isNativeVerified();
        const dim =
          follows && options.values.backdropDriver
            ? options.values.swipeDim
            : null;
        let detach: () => void;
        if (follows) {
          const attached = Animated.attachNativeEvent(
            view,
            driver.swipeEvent,
            [
              {
                nativeEvent: dim
                  ? { offset: axis, shown: dim }
                  : { offset: axis },
              },
            ],
            undefined
          );
          const stopListeningToAxis = listenTo(axis);
          const stopListeningToDim = listenTo(dim);
          detach = () => {
            attached.detach();
            stopListeningToAxis();
            stopListeningToDim();
          };
        } else {
          detach = probeNativeSwipe(view, driver.swipeEvent);
        }
        activeNativeSwipe.current = {
          driver,
          tag,
          options: swipeOptions,
          detach,
          follows,
          axis,
          dim,
          offset: 0,
          shown: 1,
          flushed: false,
        };
      } catch {
        // JavaScript follows this touch, as it does without native code.
        if (began && tag != null) {
          try {
            driver.end(tag);
          } catch {
            // Nothing more to undo.
          }
        }
      }
    };

    const settleBack = () => {
      const current = latest.current.values;
      Animated.parallel([
        Animated.spring(current.pan, {
          toValue: { x: 0, y: 0 },
          bounciness: 0,
          useNativeDriver: current.nativeDriver,
        }),
        Animated.timing(current.swipeDim, {
          toValue: 1,
          duration: 200,
          easing: DEFAULT_EASING,
          useNativeDriver: current.backdropDriver,
        }),
      ]).start();
    };

    const cancel = (gestureState: PanResponderGestureState) => {
      const options = latest.current;
      options.onSwipeCancel?.(gestureState);
      settleBack();
      if (options.scrollTo && options.scrollOffset > options.scrollOffsetMax) {
        options.scrollTo({ y: options.scrollOffsetMax, animated: true });
      }
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: (event, gestureState) => {
        const options = latest.current;
        if (!options.swipeDirection || options.phase !== 'visible') {
          return false;
        }
        if (
          options.scrollTo &&
          options.scrollOffset > 0 &&
          propagates(event, gestureState)
        ) {
          // The content is scrolled: let it scroll back up first.
          return false;
        }
        options.onSwipeStart?.(gestureState);
        // The direction is unknown until the finger moves.
        direction = null;
        return true;
      },
      onPanResponderGrant: () => {
        endNativeSwipe(activeNativeSwipe);
        asked = false;
      },
      onPanResponderStart: (_event, gestureState) => {
        // Native code follows one finger only, and stops by itself when a
        // second one lands. That finger can be gone before the next move,
        // which then sees one finger again: this is the only place that
        // learns of it. JavaScript moves the content from here on.
        if (gestureState.numberActiveTouches !== 1) {
          endNativeSwipe(activeNativeSwipe);
        }
      },
      onMoveShouldSetPanResponder: (event, gestureState) => {
        const options = latest.current;
        if (!options.swipeDirection || options.phase !== 'visible') {
          return false;
        }
        if (propagates(event, gestureState)) {
          return false;
        }
        const threshold = options.panResponderThreshold;
        const moved =
          Math.abs(gestureState.dx) >= threshold ||
          Math.abs(gestureState.dy) >= threshold;
        if (moved) {
          options.onSwipeStart?.(gestureState);
          direction = swipingDirection(gestureState);
        }
        return moved;
      },
      onPanResponderMove: (event, gestureState) => {
        const options = latest.current;
        if (!direction) {
          if (gestureState.dx === 0 && gestureState.dy === 0) {
            return;
          }
          direction = swipingDirection(gestureState);
        }

        if (isAllowed(gestureState)) {
          const shown = 1 - clamp01(travelled(gestureState));
          const current = options.values;
          const horizontal = direction === 'left' || direction === 'right';
          const axis = horizontal ? current.pan.x : current.pan.y;
          const offset = horizontal ? gestureState.dx : gestureState.dy;

          if (gestureState.numberActiveTouches !== 1) {
            // Native code follows one finger only.
            endNativeSwipe(activeNativeSwipe);
          }
          if (!asked) {
            asked = true;
            startNativeSwipe(event, gestureState, axis);
          }
          const followed = activeNativeSwipe.current;
          if (followed) {
            followed.offset = offset;
            followed.shown = shown;
          }
          if (followed?.follows && followed.flushed) {
            // Native code moves the content.
            if (!followed.dim) {
              current.swipeDim.setValue(shown);
            }
          } else {
            current.swipeDim.setValue(shown);
            axis.setValue(offset);
            if (followed) {
              // The first move is still set from here: the event that
              // native code sends is only attached once a value is set.
              followed.flushed = true;
            }
          }
          options.onSwipeMove?.(shown, gestureState);
          return;
        }

        if (options.scrollTo) {
          const max = options.scrollOffsetMax;
          let offset = options.scrollHorizontal
            ? -gestureState.dx
            : -gestureState.dy;
          if (offset > max) {
            offset -= (offset - max) / 2;
          }
          options.scrollTo(
            options.scrollHorizontal
              ? { x: offset, animated: false }
              : { y: offset, animated: false }
          );
        }
      },
      onPanResponderRelease: (_event, gestureState) => {
        endNativeSwipe(activeNativeSwipe);
        const options = latest.current;
        const complete =
          options.onSwipeComplete ??
          // The deprecated callback takes no argument.
          (options.onSwipe && (() => options.onSwipe?.()));
        if (
          complete &&
          direction &&
          distance(gestureState) > options.swipeThreshold &&
          isAllowed(gestureState)
        ) {
          completedSwipe.current = direction;
          complete(
            { swipingDirection: swipingDirection(gestureState) },
            gestureState
          );
          // If the owner keeps the modal open, put the content back.
          requestAnimationFrame(() => {
            if (latest.current.isVisible) {
              completedSwipe.current = null;
              settleBack();
            }
          });
          return;
        }
        cancel(gestureState);
      },
      onPanResponderTerminate: (_event, gestureState) => {
        endNativeSwipe(activeNativeSwipe);
        cancel(gestureState);
      },
    });
  });

  if (phase === 'hidden') {
    if (layered) {
      return null;
    }
    // The native modal stays mounted so that iOS reports `onDismiss`.
    return coverScreen ? (
      <Modal transparent visible={false} onDismiss={onDismiss} />
    ) : null;
  }

  const dragged = [{ translateX: pan.x }, { translateY: pan.y }];

  const content = (
    <Animated.View
      pointerEvents="box-none"
      {...viewProps}
      {...(native ? { ref: setContentView } : null)}
      {...(swipeDirection ? panResponder.panHandlers : null)}
      style={[
        styles.content,
        { margin: width * 0.05 },
        userStyle,
        program
          ? [
              restOf(animatedStyle.style),
              // Where the entrance starts, then where the content rests.
              // Native code sets the opacity and the transform from the
              // first frame on, and React Native keeps what native code set
              // for as long as this style stays the same. An entrance that
              // is played backwards keeps it: a new style would put the
              // content at rest for a frame.
              poseStyle(program, kind === 'in' && phase !== 'visible' ? 0 : 1),
            ]
          : [
              animatedStyle.style,
              {
                transform: [
                  // With native code placing the content, the view around
                  // it carries the swipe.
                  ...(engine ? [] : dragged),
                  ...animatedStyle.transform,
                  ...(Array.isArray(userTransform) ? userTransform : []),
                ],
              },
            ],
      ]}
    >
      {children}
    </Animated.View>
  );
  // The view around the content. With `engine` it moves with a swipe.
  const Layer = engine ? Animated.View : View;
  const layerStyle = engine
    ? [styles.keyboardAvoiding, { transform: dragged }]
    : styles.keyboardAvoiding;

  const backdropStyle = [
    styles.fill,
    {
      backgroundColor: customBackdrop ? undefined : backdropColor,
      opacity: Animated.multiply(backdropProgress, swipeDim).interpolate({
        inputRange: [0, 1],
        outputRange: [0, backdropOpacity],
      }),
    },
  ];

  const backdrop = !hasBackdrop ? null : customBackdrop ? (
    <Animated.View
      {...(native ? { ref: backdropView } : null)}
      style={backdropStyle}
      testID={backdropTestID}
    >
      {customBackdrop}
    </Animated.View>
  ) : (
    <Pressable
      style={styles.fill}
      onPress={onBackdropPress}
      accessible={!!(onBackdropPress && backdropAccessibilityLabel)}
      accessibilityRole="button"
      accessibilityLabel={backdropAccessibilityLabel}
      testID={backdropTestID}
    >
      <Animated.View
        {...(native ? { ref: backdropView } : null)}
        style={backdropStyle}
      />
    </Pressable>
  );

  const body = (
    <HostContext.Provider value={host}>
      {backdrop}
      {avoidKeyboard ? (
        <KeyboardAvoidingView
          // On Android the window resizes for the keyboard on its own,
          // unless it draws under the system bars.
          behavior={
            Platform.OS === 'ios' ||
            layered ||
            (coverScreen && statusBarTranslucent)
              ? 'padding'
              : undefined
          }
          pointerEvents="box-none"
          style={styles.keyboardAvoiding}
        >
          {engine ? (
            <Animated.View pointerEvents="box-none" style={layerStyle}>
              {content}
            </Animated.View>
          ) : (
            content
          )}
        </KeyboardAvoidingView>
      ) : (
        // A layer of its own, so that content tilted by a 3D transform, such
        // as a flip, does not cut through the backdrop.
        <Layer collapsable={false} pointerEvents="box-none" style={layerStyle}>
          {content}
        </Layer>
      )}
    </HostContext.Provider>
  );

  if (!coverScreen) {
    return (
      <View
        accessibilityViewIsModal
        pointerEvents="box-none"
        testID={testID}
        style={[styles.fill, styles.inPlace]}
      >
        {body}
      </View>
    );
  }

  if (layered && WindowLayer) {
    return (
      <WindowLayer onSize={onLayerSize} style={styles.layer}>
        <View
          accessibilityViewIsModal
          pointerEvents="box-none"
          testID={testID}
          style={[
            styles.layerRoot,
            // Until native code says, the window is the best guess.
            layerSize ?? { width: window.width, height: window.height },
          ]}
        >
          {body}
        </View>
      </WindowLayer>
    );
  }

  return (
    <Modal
      transparent
      animationType="none"
      visible
      testID={testID}
      statusBarTranslucent={statusBarTranslucent}
      navigationBarTranslucent={navigationBarTranslucent}
      hardwareAccelerated={hardwareAccelerated}
      supportedOrientations={supportedOrientations}
      presentationStyle={presentationStyle}
      onOrientationChange={onOrientationChange}
      onDismiss={onDismiss}
      onRequestClose={() => onBackButtonPress?.()}
      onShow={(event) => {
        presented.current = true;
        whenPresented.current?.();
        onShow?.(event);
      }}
    >
      {body}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  inPlace: {
    zIndex: 2,
  },
  // The native view of the layer stays where the modal is declared, and
  // takes no room there. Its child is drawn from the corner of the window.
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  },
  layerRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  // Also the style of the plain wrapper of the content.
  keyboardAvoiding: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
});
