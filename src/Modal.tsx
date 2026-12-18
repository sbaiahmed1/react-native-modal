import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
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

// How long to wait for the native modal to report that it is on screen
// before starting the entrance anyway.
const PRESENTATION_TIMEOUT = 150;

const DEFAULT_ORIENTATIONS: Orientation[] = ['portrait', 'landscape'];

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

  // The gesture handlers and the animation callbacks outlive a render, so
  // they read the current props and state from here.
  const latest = useRef({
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
  const motion = useRef({ from: 0, to: 0, startedAt: 0, duration: 0 });
  // Whether the native modal is on screen, and what to run once it is.
  const presented = useRef(false);
  const whenPresented = useRef<(() => void) | null>(null);

  useEffect(() => {
    const changed = announced.current !== phase;
    announced.current = phase;

    if (phase === 'visible') {
      if (changed) {
        latest.current.onModalShow?.();
      }
      return;
    }
    if (phase === 'hidden') {
      presented.current = false;
      pan.setValue({ x: 0, y: 0 });
      swipeDim.setValue(1);
      if (changed) {
        latest.current.onModalHide?.();
      }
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

    const start = () => {
      if (cancelled || animation) {
        return;
      }
      whenPresented.current = null;
      if (timeout) {
        clearTimeout(timeout);
      }

      const now = Date.now();
      const last = motion.current;
      const elapsed =
        last.duration > 0 ? clamp01((now - last.startedAt) / last.duration) : 1;
      const from = last.from + (last.to - last.from) * elapsed;
      const to = entering ? 1 : 0;
      const distance = Math.abs(to - from);
      const options = latest.current;
      const duration =
        distance *
        (entering ? options.animationInTiming : options.animationOutTiming);
      motion.current = { from, to, startedAt: now, duration };

      animation = Animated.parallel([
        Animated.timing(progress, {
          toValue: to,
          duration,
          easing: easing.current,
          useNativeDriver: nativeDriver,
        }),
        Animated.timing(backdropProgress, {
          toValue: to,
          duration:
            distance *
            (entering
              ? options.backdropTransitionInTiming
              : options.backdropTransitionOutTiming),
          easing: DEFAULT_EASING,
          useNativeDriver: backdropDriver,
        }),
      ]);
      animation.start(({ finished }) => {
        if (finished && !cancelled) {
          dispatch({ type: 'settled' });
        }
      });
    };

    // Presenting the native modal takes a few frames. Starting the entrance
    // before it is on screen would skip the beginning of the animation.
    if (
      entering &&
      latest.current.coverScreen &&
      Platform.OS !== 'web' &&
      !presented.current
    ) {
      whenPresented.current = start;
      timeout = setTimeout(start, PRESENTATION_TIMEOUT);
    } else {
      start();
    }

    return () => {
      cancelled = true;
      whenPresented.current = null;
      if (timeout) {
        clearTimeout(timeout);
      }
      animation?.stop();
    };
  }, [
    phase,
    nativeDriver,
    backdropDriver,
    progress,
    backdropProgress,
    pan,
    swipeDim,
  ]);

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

  // The native modal reports the back button itself. In place, listen for it.
  const listensToBack =
    !coverScreen && phase !== 'hidden' && Platform.OS !== 'web';
  useEffect(() => {
    if (!listensToBack) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        const handler = latest.current.onBackButtonPress;
        if (!handler || !latest.current.isVisible) {
          return false;
        }
        handler();
        return true;
      }
    );
    return () => subscription.remove();
  }, [listensToBack]);

  const [panResponder] = useState(() => {
    let direction: Direction | null = null;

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
      onPanResponderMove: (_event, gestureState) => {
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
          current.swipeDim.setValue(shown);
          if (direction === 'left' || direction === 'right') {
            current.pan.x.setValue(gestureState.dx);
          } else {
            current.pan.y.setValue(gestureState.dy);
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
        cancel(gestureState);
      },
    });
  });

  if (phase === 'hidden') {
    // The native modal stays mounted so that iOS reports `onDismiss`.
    return coverScreen ? (
      <Modal transparent visible={false} onDismiss={onDismiss} />
    ) : null;
  }

  const { transform: userTransform, ...userStyle } =
    StyleSheet.flatten(style) ?? {};

  const content = (
    <Animated.View
      pointerEvents="box-none"
      {...viewProps}
      {...(swipeDirection ? panResponder.panHandlers : null)}
      style={[
        styles.content,
        { margin: width * 0.05 },
        userStyle,
        animatedStyle.style,
        {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            ...animatedStyle.transform,
            ...(Array.isArray(userTransform) ? userTransform : []),
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );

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
    <Animated.View style={backdropStyle} testID={backdropTestID}>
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
      <Animated.View style={backdropStyle} />
    </Pressable>
  );

  const body = (
    <>
      {backdrop}
      {avoidKeyboard ? (
        <KeyboardAvoidingView
          // On Android the window resizes for the keyboard on its own,
          // unless it draws under the system bars.
          behavior={
            Platform.OS === 'ios' || (coverScreen && statusBarTranslucent)
              ? 'padding'
              : undefined
          }
          pointerEvents="box-none"
          style={styles.keyboardAvoiding}
        >
          {content}
        </KeyboardAvoidingView>
      ) : (
        // A layer of its own, so that content tilted by a 3D transform, such
        // as a flip, does not cut through the backdrop.
        <View
          collapsable={false}
          pointerEvents="box-none"
          style={styles.keyboardAvoiding}
        >
          {content}
        </View>
      )}
    </>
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
  // Also the style of the plain wrapper of the content.
  keyboardAvoiding: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
});
