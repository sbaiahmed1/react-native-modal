import { Animated, NativeModules, Platform } from 'react-native';
import type { Spec } from './NativeSbaiahmedModal';
import type { Direction } from './types';

/** What `play` ended with. */
export type PlayResult = 'finished' | 'replaced' | 'undelivered' | 'unwritten';

/**
 * The native code of the modal, when the app has it. It plays the entrance
 * and the exit, and follows a swipe, on the UI thread. It places the content
 * itself, and writes to the animated values of the modal through two events.
 */
export type NativeDriver = {
  /**
   * Whether native code may place the content itself. It sets the opacity
   * and the transform of a view the way React Native's own animations do,
   * which is only known to work on the versions it was tested on.
   */
  readonly poses: boolean;
  /**
   * Whether the app has the native view that shows a modal in a layer over
   * the app, instead of a native modal window.
   */
  readonly layer: boolean;
  /** The event of an entrance or an exit. It has `progress` and `backdrop`. */
  readonly progressEvent: string;
  /** The event of a swipe. It has `offset` and `shown`. */
  readonly swipeEvent: string;
  /**
   * Moves the values attached to a view from where they are to `to`. The
   * easings are sampled 60 times a second. With `wait`, it first waits for
   * the view to be on screen, for at most that long. With a `program`, it
   * also places the view on every frame.
   */
  play(
    viewTag: number,
    options: {
      from: number;
      to: number;
      duration: number;
      frames: number[];
      backdropDuration: number;
      backdropFrames: number[];
      wait: number | null;
      program: number[] | null;
      /** The view of the backdrop, which fades with the play. */
      backdropTag: number | null;
    },
    onEnd: (result: PlayResult) => void
  ): void;
  /**
   * Places a view where a program puts it for a progress, at once. A play
   * with a program that is running on the view takes the program instead,
   * and goes on with it from where it is.
   */
  pose(viewTag: number, program: number[], progress: number): void;
  /** Stops where it is. With `forget`, the position is dropped too. */
  stop(viewTag: number, forget: boolean): void;
  /**
   * How long ago the last `play` began to move, in milliseconds, or null
   * for a view that native code knows nothing about.
   */
  elapsed(viewTag: number): number | null;
  /** Sends one value to the animated values attached to view -1. */
  probe(): void;
  /** Observes the touches on a view, so that a swipe on it can be followed. */
  watch(viewTag: number): void;
  unwatch(viewTag: number): void;
  /**
   * Starts to follow the touch that is down. Returns false when native code
   * does not see that touch. Called again with the same options during the
   * swipe, it sends the position again.
   */
  begin(
    viewTag: number,
    options: {
      direction: Direction;
      x0: number;
      y0: number;
      width: number;
      height: number;
      /** The time of the touch event that JavaScript is handling. */
      timestamp: number;
    }
  ): boolean;
  /** Stops. Returns where the content was left, or null if it did not move. */
  end(viewTag: number): { offset: number; shown: number } | null;
};

const DIRECTIONS: { [K in Direction]: number } = {
  up: 0,
  down: 1,
  left: 2,
  right: 3,
};

const RESULTS: PlayResult[] = [
  'replaced',
  'finished',
  'undelivered',
  'unwritten',
];

// The minor versions of React Native that the native code was run on, from
// the first one in which every app is on the New Architecture. The placing
// of the content uses the path that React Native's own animations write
// through. The layer of a modal uses the way React Native reads touches and
// measures views. Both change between versions.
const OLDEST_TESTED_MINOR = 82;
const NEWEST_TESTED_MINOR = 88;

const isTestedVersion = () => {
  const version = (
    Platform.constants as {
      reactNativeVersion?: { major?: number; minor?: number };
    }
  )?.reactNativeVersion;
  const minor = version?.minor;
  return (
    version?.major === 0 &&
    minor != null &&
    minor >= OLDEST_TESTED_MINOR &&
    minor <= NEWEST_TESTED_MINOR
  );
};

// An app built from an older version of the library has the module without
// the view, and without the method that tells. On iOS, this call is also
// what tells React Native about the view: it has to come before a modal is
// shown in a layer.
const hasLayerView = (native: Spec) => {
  try {
    return typeof native.hasLayer === 'function' && native.hasLayer() === true;
  } catch {
    return false;
  }
};

const createDriver = (native: Spec): NativeDriver => ({
  poses: isTestedVersion(),
  layer: isTestedVersion() && hasLayerView(native),
  progressEvent: 'onSbaiahmedModalProgress',
  swipeEvent: 'onSbaiahmedModalSwipe',
  play: (viewTag, options, onEnd) =>
    native.play(
      viewTag,
      options.from,
      options.to,
      options.duration,
      options.frames,
      options.backdropDuration,
      options.backdropFrames,
      options.wait ?? -1,
      options.program ?? [],
      options.backdropTag ?? -1,
      (result) => onEnd(RESULTS[result] ?? 'undelivered')
    ),
  pose: (viewTag, program, progress) => native.pose(viewTag, program, progress),
  stop: (viewTag, forget) => native.stop(viewTag, forget),
  elapsed: (viewTag) => {
    const elapsed = native.elapsed(viewTag);
    return elapsed >= 0 ? elapsed : null;
  },
  probe: () => native.probe(),
  watch: (viewTag) => native.watch(viewTag),
  unwatch: (viewTag) => native.unwatch(viewTag),
  begin: (viewTag, { direction, x0, y0, width, height, timestamp }) =>
    native.begin(
      viewTag,
      DIRECTIONS[direction],
      x0,
      y0,
      width,
      height,
      timestamp
    ),
  end: (viewTag) => {
    const { moved, offset, shown } = native.end(viewTag);
    return moved ? { offset, shown } : null;
  },
});

// `NativeModules` exists on every platform, the web included, and gives
// undefined for a module that is not in the app: in Expo Go, in Jest, or in
// an app that was built before the library had native code.
const findDriver = (): NativeDriver | null => {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    return null;
  }
  const native = (NativeModules as { SbaiahmedModal?: Spec }).SbaiahmedModal;
  return native ? createDriver(native) : null;
};

// After this many swipes during which native code ran but moved no animated
// value, native code is left alone.
const MAX_FAILURES = 3;

let driver: NativeDriver | null | undefined;
let enabled = true;
// Whether a native event was seen to move an animated value. Until then,
// JavaScript animates, as it does without native code.
let verified = false;
let failures = 0;
let probing = false;
// Whether native code failed to place a view. It then leaves the content to
// React Native's animations, and still times them.
let unwritten = false;
// Only native events write to this value. Nothing on screen reads it.
let probe: Animated.Value | null = null;
// Setting this value makes React Native send what it has queued to the UI
// thread. On iOS, attaching an event to a value waits for that.
let sync: Animated.Value | null = null;

const warn = (message: string) => {
  if (__DEV__) {
    console.warn(`[react-native-modal] ${message}`);
  }
};

const giveUp = () => {
  failures = MAX_FAILURES;
  warn(
    'The native code of the modal moves nothing in this app: it animates ' +
      'in JavaScript. This version of React Native may not be supported.'
  );
};

/**
 * Turns the native code of the modal off, or on again. It is on when the
 * app has it. With `false`, every modal shown afterwards animates and
 * swipes as it does without native code.
 */
export const setNativeEngine = (on: boolean) => {
  enabled = on;
};

/** Replaces the native code, in tests. `undefined` looks for it again. */
export const setNativeDriver = (next: NativeDriver | null | undefined) => {
  driver = next;
  verified = false;
  failures = 0;
  probing = false;
  unwritten = false;
  probe?.removeAllListeners();
  verifiedListeners.clear();
};

/** The native code to use, if the app has it and it works. */
export const getNativeDriver = () => {
  if (driver === undefined) {
    driver = findDriver();
  }
  return enabled && failures < MAX_FAILURES ? driver : null;
};

export const isNativeVerified = () => verified;

// What to call once the check says that native code works.
const verifiedListeners = new Set<() => void>();

/**
 * Whether the check of native code is on its way: it has not said yet that
 * native code works, and it still can.
 */
export const isNativeProbing = () =>
  probing && !verified && getNativeDriver() !== null;

/**
 * Calls `listener` once, when the check says that native code works.
 * Returns the function that stops waiting for it.
 */
export const whenNativeVerified = (listener: () => void) => {
  verifiedListeners.add(listener);
  return () => {
    verifiedListeners.delete(listener);
  };
};

/**
 * Whether a modal can be shown in a layer over the app: the app has the
 * native view for it, on a version of React Native that it was tested on,
 * and the native code is not turned off. A swipe that native code failed to
 * follow says nothing about the layer, so it does not count here.
 */
export const hasLayer = () => {
  if (driver === undefined) {
    driver = findDriver();
  }
  return enabled && driver?.layer === true;
};

/** Whether native code may place the content of a modal itself. */
export const canPose = (current: NativeDriver | null) =>
  !!current?.poses && verified && !unwritten;

/** Called when native code could not place a view. */
export const reportUnwritten = () => {
  if (!unwritten) {
    unwritten = true;
    warn(
      'The native code of the modal could not place the content in this ' +
        'app: React Native animates it.'
    );
  }
};

const probeValue = () => {
  if (!probe) {
    probe = new Animated.Value(0);
  }
  if (!probe.hasListeners()) {
    probe.addListener(() => {
      verified = true;
      failures = 0;
      probe?.removeAllListeners();
      // React Native only tells the UI thread that nobody listens any more
      // with the next thing it sends there.
      flushNative();
      const waiting = [...verifiedListeners];
      verifiedListeners.clear();
      waiting.forEach((listener) => listener());
    });
  }
  return probe;
};

/** The value to map `sync` to, in an event that native code sends. */
export const syncValue = () => {
  if (!sync) {
    sync = new Animated.Value(0);
  }
  return sync;
};

/** Sends what React Native has queued for the UI thread. */
export const flushNative = () => {
  sync?.setValue(0);
};

/**
 * Checks once that an event of native code moves an animated value in this
 * app. It needs no view and no touch.
 */
export const verifyNative = () => {
  const current = getNativeDriver();
  if (!current || verified || probing) {
    return;
  }
  probing = true;
  try {
    Animated.attachNativeEvent(
      -1,
      current.progressEvent,
      [{ nativeEvent: { progress: probeValue(), sync: syncValue() } }],
      undefined
    );
    flushNative();
    current.probe();
  } catch {
    giveUp();
  }
};

/**
 * Sends the swipe events of a view to a value that nothing shows, to learn
 * whether they arrive. Returns the function that stops it.
 */
export const probeNativeSwipe = (view: unknown, eventName: string) =>
  Animated.attachNativeEvent(
    view,
    eventName,
    [{ nativeEvent: { offset: probeValue() } }],
    undefined
  ).detach;

/** Called when native code followed a swipe that was only a check. */
export const endNativeSwipeProbe = (moved: boolean) => {
  if (!moved || verified) {
    return;
  }
  failures += 1;
  if (failures === MAX_FAILURES) {
    giveUp();
  }
};

/** Called when native code played, and no animated value moved. */
export const reportUndelivered = () => {
  if (failures < MAX_FAILURES) {
    giveUp();
  }
};
