import { Animated, Easing, StyleSheet } from 'react-native';
import { DEFINITIONS } from './definitions';
import type {
  AnimationName,
  CustomAnimation,
  Direction,
  EasingFunction,
  EasingName,
  SupportedAnimation,
} from './types';

export type AnimationKind = 'in' | 'out';

type Size = { width: number; height: number };
type Value = number | string;
type Range = { inputRange: number[]; outputRange: Value[] };

/**
 * An animation ready to be mapped onto an animated value. `order` lists the
 * properties in the order they first appear, which is the order transforms
 * are applied in.
 */
export type CompiledAnimation = {
  order: string[];
  ranges: { [property: string]: Range };
  /** Properties that keep one value while the animation is in use. */
  fixed: { [property: string]: unknown };
  easing: EasingFunction;
};

export const EASINGS: { [K in EasingName]: EasingFunction } = {
  // The CSS easings.
  'linear': Easing.linear,
  'ease': Easing.bezier(0.25, 0.1, 0.25, 1),
  'ease-in': Easing.bezier(0.42, 0, 1, 1),
  'ease-out': Easing.bezier(0, 0, 0.58, 1),
  'ease-in-out': Easing.bezier(0.42, 0, 0.58, 1),

  // The Penner equations, as cubic bezier curves.
  'ease-in-cubic': Easing.bezier(0.55, 0.055, 0.675, 0.19),
  'ease-out-cubic': Easing.bezier(0.215, 0.61, 0.355, 1),
  'ease-in-out-cubic': Easing.bezier(0.645, 0.045, 0.355, 1),

  'ease-in-circ': Easing.bezier(0.6, 0.04, 0.98, 0.335),
  'ease-out-circ': Easing.bezier(0.075, 0.82, 0.165, 1),
  'ease-in-out-circ': Easing.bezier(0.785, 0.135, 0.15, 0.86),

  'ease-in-expo': Easing.bezier(0.95, 0.05, 0.795, 0.035),
  'ease-out-expo': Easing.bezier(0.19, 1, 0.22, 1),
  'ease-in-out-expo': Easing.bezier(1, 0, 0, 1),

  'ease-in-quad': Easing.bezier(0.55, 0.085, 0.68, 0.53),
  'ease-out-quad': Easing.bezier(0.25, 0.46, 0.45, 0.94),
  'ease-in-out-quad': Easing.bezier(0.455, 0.03, 0.515, 0.955),

  'ease-in-quart': Easing.bezier(0.895, 0.03, 0.685, 0.22),
  'ease-out-quart': Easing.bezier(0.165, 0.84, 0.44, 1),
  'ease-in-out-quart': Easing.bezier(0.77, 0, 0.175, 1),

  'ease-in-quint': Easing.bezier(0.755, 0.05, 0.855, 0.06),
  'ease-out-quint': Easing.bezier(0.23, 1, 0.32, 1),
  'ease-in-out-quint': Easing.bezier(0.86, 0, 0.07, 1),

  'ease-in-sine': Easing.bezier(0.47, 0, 0.745, 0.715),
  'ease-out-sine': Easing.bezier(0.39, 0.575, 0.565, 1),
  'ease-in-out-sine': Easing.bezier(0.445, 0.05, 0.55, 0.95),

  'ease-in-back': Easing.bezier(0.6, -0.28, 0.735, 0.045),
  'ease-out-back': Easing.bezier(0.175, 0.885, 0.32, 1.275),
  'ease-in-out-back': Easing.bezier(0.68, -0.55, 0.265, 1.55),
};

/** The easing of every animation and transition that does not set one. */
export const DEFAULT_EASING = EASINGS.ease;

const TRANSFORMS: readonly string[] = [
  'perspective',
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
  'scale',
  'scaleX',
  'scaleY',
  'skewX',
  'skewY',
  'translateX',
  'translateY',
];

export const isTransform = (property: string) => TRANSFORMS.includes(property);

// What the native driver animates, besides transforms, on every supported
// React Native version. Layout properties are not part of it.
const NATIVE_STYLES: readonly string[] = [
  'opacity',
  'backgroundColor',
  'borderBottomColor',
  'borderColor',
  'borderEndColor',
  'borderLeftColor',
  'borderRightColor',
  'borderStartColor',
  'borderTopColor',
  'color',
  'tintColor',
  'borderRadius',
  'borderBottomEndRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderBottomStartRadius',
  'borderTopEndRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderTopStartRadius',
  'elevation',
  'shadowOpacity',
  'shadowRadius',
  'zIndex',
];

const isNative = (property: string) =>
  isTransform(property) || NATIVE_STYLES.includes(property);

const warned = new Set<string>();
const warnOnce = (message: string) => {
  if (__DEV__ && !warned.has(message)) {
    warned.add(message);
    console.warn(`[react-native-modal] ${message}`);
  }
};

const resolveEasing = (easing: CustomAnimation['easing']): EasingFunction => {
  if (typeof easing === 'function') {
    return easing;
  }
  if (easing == null) {
    return DEFAULT_EASING;
  }
  const named = EASINGS[easing];
  if (!named) {
    warnOnce(`Unknown easing "${String(easing)}". Used "ease".`);
    return DEFAULT_EASING;
  }
  return named;
};

// Moves the entries of a `transform` array to plain keys.
const flatten = (style: unknown): { [property: string]: unknown } => {
  const { transform, ...flat } = (StyleSheet.flatten(style as object) ??
    {}) as { transform?: unknown; [property: string]: unknown };
  if (Array.isArray(transform)) {
    for (const entry of transform) {
      Object.assign(flat, entry);
    }
  }
  return flat;
};

const position = (key: string) =>
  key === 'from' ? 0 : key === 'to' ? 1 : Number(key);

/**
 * Whether two animations are the same name, or objects with the same
 * content. Functions, such as an easing, are compared by identity.
 */
export const sameAnimation = (a: unknown, b: unknown): boolean => {
  if (a === b) {
    return true;
  }
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  ) {
    return false;
  }
  const left = a as { [key: string]: unknown };
  const right = b as { [key: string]: unknown };
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => sameAnimation(left[key], right[key]))
  );
};

/** Turns keyframes into one input and output range per property. */
export const compile = (definition: CustomAnimation): CompiledAnimation => {
  const frames = new Map<number, { [property: string]: unknown }>();
  for (const [key, value] of Object.entries(definition)) {
    if (key === 'easing' || key === 'style') {
      continue;
    }
    const at = position(key);
    if (!(at >= 0 && at <= 1) || value == null || typeof value !== 'object') {
      warnOnce(`Ignored the keyframe "${key}": use from, to, or 0 to 1.`);
      continue;
    }
    // A number wins over `from` or `to` for the same position.
    if (!frames.has(at) || (key !== 'from' && key !== 'to')) {
      frames.set(at, flatten(value));
    }
  }

  const fixed = flatten(definition.style);
  const order = Object.keys(fixed);
  const ranges: CompiledAnimation['ranges'] = {};

  for (const at of [...frames.keys()].sort((a, b) => a - b)) {
    for (const [property, value] of Object.entries(frames.get(at)!)) {
      if (typeof value !== 'number' && typeof value !== 'string') {
        continue;
      }
      if (!ranges[property]) {
        ranges[property] = { inputRange: [], outputRange: [] };
        if (!order.includes(property)) {
          order.push(property);
        }
      }
      ranges[property].inputRange.push(at);
      ranges[property].outputRange.push(value);
    }
  }

  for (const [property, range] of Object.entries(ranges)) {
    // A property set in one keyframe only keeps that value.
    if (range.inputRange.length === 1) {
      fixed[property] = range.outputRange[0];
      delete ranges[property];
      continue;
    }
    // Before its first keyframe and after its last, a property keeps the
    // value of that keyframe.
    if (range.inputRange[0]! > 0) {
      range.inputRange.unshift(0);
      range.outputRange.unshift(range.outputRange[0]!);
    }
    if (range.inputRange[range.inputRange.length - 1]! < 1) {
      range.inputRange.push(1);
      range.outputRange.push(range.outputRange[range.outputRange.length - 1]!);
    }
  }

  return { order, ranges, fixed, easing: resolveEasing(definition.easing) };
};

const slide = (
  property: 'translateX' | 'translateY',
  from: number,
  to: number
): CustomAnimation => ({ from: { [property]: from }, to: { [property]: to } });

// The slides cover the whole window, whatever its size.
const SLIDES: { [name: string]: (size: Size) => CustomAnimation } = {
  slideInUp: ({ height }) => slide('translateY', height, 0),
  slideInDown: ({ height }) => slide('translateY', -height, 0),
  slideInLeft: ({ width }) => slide('translateX', -width, 0),
  slideInRight: ({ width }) => slide('translateX', width, 0),
  slideOutUp: ({ height }) => slide('translateY', 0, -height),
  slideOutDown: ({ height }) => slide('translateY', 0, height),
  slideOutLeft: ({ width }) => slide('translateX', 0, -width),
  slideOutRight: ({ width }) => slide('translateX', 0, width),
};

const PRESETS: { [name: string]: CustomAnimation } = DEFINITIONS;

/** The name of every built-in animation. */
export const ANIMATION_NAMES = [
  ...Object.keys(SLIDES),
  ...Object.keys(PRESETS),
] as AnimationName[];

const SWIPE_OUT: { [K in Direction]: AnimationName } = {
  up: 'slideOutUp',
  down: 'slideOutDown',
  left: 'slideOutLeft',
  right: 'slideOutRight',
};

/** The animation that continues a completed swipe off the screen. */
export const swipeOutAnimation = (direction: Direction): AnimationName =>
  SWIPE_OUT[direction];

const compiledPresets = new Map<string, CompiledAnimation>();

export const resolveAnimation = (
  animation: SupportedAnimation,
  kind: AnimationKind,
  size: Size
): CompiledAnimation => {
  if (typeof animation === 'object' && animation !== null) {
    return compile(animation);
  }
  const sized = Object.hasOwn(SLIDES, animation) ? SLIDES[animation] : null;
  if (sized) {
    return compile(sized(size));
  }
  let name: string = animation;
  if (!Object.hasOwn(PRESETS, name)) {
    warnOnce(`Unknown animation "${String(animation)}". Used a fade.`);
    name = kind === 'in' ? 'fadeIn' : 'fadeOut';
  }
  let compiled = compiledPresets.get(name);
  if (!compiled) {
    compiled = compile(PRESETS[name]!);
    compiledPresets.set(name, compiled);
  }
  return compiled;
};

/**
 * Whether an animation changes a property that the native driver cannot
 * animate, such as `height`.
 */
export const needsJSDriver = (animation: SupportedAnimation): boolean => {
  if (typeof animation !== 'object' || animation === null) {
    return false;
  }
  return Object.keys(compile(animation).ranges).some(
    (property) => !isNative(property)
  );
};

type Interpolated = Animated.AnimatedInterpolation<number | string>;

export type AnimatedContentStyle = {
  style: { [property: string]: unknown };
  transform: { [property: string]: unknown }[];
};

/**
 * Maps `progress` (0 is hidden, 1 is shown) onto the animation. An "out"
 * animation plays as progress goes from 1 down to 0.
 */
export const buildAnimatedStyle = (
  progress: Animated.Value,
  { order, ranges, fixed }: CompiledAnimation,
  kind: AnimationKind,
  nativeDriver: boolean
): AnimatedContentStyle => {
  const result: AnimatedContentStyle = { style: {}, transform: [] };

  for (const property of order) {
    let value: unknown = fixed[property];
    const range = ranges[property];
    if (range && nativeDriver && !isNative(property)) {
      warnOnce(
        `The native driver cannot animate "${property}": left it out. ` +
          'Remove useNativeDriver to animate it.'
      );
      continue;
    }
    if (range) {
      const interpolated: Interpolated = progress.interpolate(
        kind === 'in'
          ? {
              inputRange: range.inputRange,
              outputRange: range.outputRange as number[],
            }
          : {
              inputRange: range.inputRange.map((at) => 1 - at).reverse(),
              outputRange: [...range.outputRange].reverse() as number[],
            }
      );
      value = interpolated;
    }
    if (value === undefined) {
      continue;
    }
    if (isTransform(property)) {
      result.transform.push({ [property]: value });
    } else {
      result.style[property] = value;
    }
  }

  return result;
};
