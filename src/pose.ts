import { isTransform } from './animations';
import type { AnimationKind, CompiledAnimation } from './animations';

/**
 * One value of a pose: the opacity, or one entry of the transform. It either
 * follows the progress of the animation, or keeps one value. Angles are in
 * radians.
 */
export type PoseOp = {
  property: string;
  input?: number[];
  output?: number[];
  value?: number;
};

/**
 * An animation in the form that native code plays: where the content is,
 * for any progress from 0 (hidden) to 1 (shown). The transform is in the
 * order it is applied in, with the transform of the owner's style last.
 */
export type PoseProgram = {
  opacity: PoseOp;
  transform: PoseOp[];
};

export type Pose = {
  opacity: number;
  transform: { property: string; value: number }[];
};

// The number that native code knows each property by.
const CODES: { [property: string]: number } = {
  opacity: 0,
  perspective: 1,
  rotate: 2,
  rotateX: 3,
  rotateY: 4,
  rotateZ: 5,
  scale: 6,
  scaleX: 7,
  scaleY: 8,
  skewX: 9,
  skewY: 10,
  translateX: 11,
  translateY: 12,
};

const ANGLES: readonly string[] = [
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
  'skewX',
  'skewY',
];

// A number that native code can use as it is, or null. An angle is a string
// such as '45deg' or '0.5rad'. A percentage is not a number: only React
// Native knows what it is a percentage of.
const toNumber = (property: string, value: unknown): number | null => {
  if (ANGLES.includes(property)) {
    if (typeof value !== 'string') {
      return null;
    }
    const amount = parseFloat(value);
    if (!Number.isFinite(amount)) {
      return null;
    }
    if (value.endsWith('deg')) {
      return (amount * Math.PI) / 180;
    }
    return value.endsWith('rad') ? amount : null;
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const toNumbers = (property: string, values: unknown[]): number[] | null => {
  const numbers: number[] = [];
  for (const value of values) {
    const number = toNumber(property, value);
    if (number === null) {
      return null;
    }
    numbers.push(number);
  }
  return numbers;
};

/**
 * Turns a compiled animation into a program for native code, or returns
 * null when native code cannot play it: it only moves the opacity and the
 * transform, with plain numbers and angles. The opacity and the transform
 * of the owner's style are part of the program, because native code is then
 * the only one to set those two.
 */
export const toProgram = (
  { order, ranges, fixed }: CompiledAnimation,
  kind: AnimationKind,
  ownerTransform: unknown,
  ownerOpacity?: unknown
): PoseProgram | null => {
  let opacity: PoseOp | null = null;
  const transform: PoseOp[] = [];

  for (const property of order) {
    const range = ranges[property];
    const animatable = property === 'opacity' || isTransform(property);
    if (!animatable) {
      if (range) {
        return null;
      }
      // A style that does not move stays a style.
      continue;
    }

    let op: PoseOp;
    if (range) {
      const output = toNumbers(property, range.outputRange);
      if (!output) {
        return null;
      }
      // An "out" animation plays as the progress goes from 1 down to 0.
      op =
        kind === 'in'
          ? { property, input: range.inputRange, output }
          : {
              property,
              input: range.inputRange.map((at) => 1 - at).reverse(),
              output: output.reverse(),
            };
    } else {
      if (fixed[property] === undefined) {
        continue;
      }
      const value = toNumber(property, fixed[property]);
      if (value === null) {
        return null;
      }
      op = { property, value };
    }

    if (property === 'opacity') {
      opacity = op;
    } else {
      transform.push(op);
    }
  }

  if (!opacity) {
    // The animation leaves the opacity to the style of the owner.
    if (ownerOpacity == null) {
      opacity = { property: 'opacity', value: 1 };
    } else if (
      typeof ownerOpacity === 'number' &&
      Number.isFinite(ownerOpacity)
    ) {
      opacity = { property: 'opacity', value: ownerOpacity };
    } else {
      return null;
    }
  }

  if (ownerTransform != null) {
    if (!Array.isArray(ownerTransform)) {
      return null;
    }
    for (const entry of ownerTransform) {
      const keys =
        typeof entry === 'object' && entry !== null ? Object.keys(entry) : [];
      const property = keys[0];
      if (keys.length !== 1 || !property || !isTransform(property)) {
        return null;
      }
      const value = toNumber(
        property,
        (entry as { [key: string]: unknown })[property]
      );
      if (value === null) {
        return null;
      }
      transform.push({ property, value });
    }
  }

  return { opacity, transform };
};

// The interpolation of React Native's Animated, with its default of
// extending the first and the last segment past their ends: an easing such
// as "ease-out-back" takes the progress past 1.
const interpolate = (value: number, input: number[], output: number[]) => {
  let index = 1;
  while (index < input.length - 1 && input[index]! < value) {
    index += 1;
  }
  const inputMin = input[index - 1]!;
  const inputMax = input[index]!;
  const outputMin = output[index - 1]!;
  const outputMax = output[index]!;
  if (outputMin === outputMax) {
    return outputMin;
  }
  if (inputMin === inputMax) {
    return value <= inputMin ? outputMin : outputMax;
  }
  return (
    outputMin +
    ((outputMax - outputMin) * (value - inputMin)) / (inputMax - inputMin)
  );
};

const valueAt = (op: PoseOp, progress: number) =>
  op.input && op.output
    ? interpolate(progress, op.input, op.output)
    : (op.value ?? 0);

/** Where the content is for a progress. Native code does the same sums. */
export const poseAt = (program: PoseProgram, progress: number): Pose => ({
  opacity: valueAt(program.opacity, progress),
  transform: program.transform.map((op) => ({
    property: op.property,
    value: valueAt(op, progress),
  })),
});

/** A pose as a style, for the render before native code takes over. */
export const poseStyle = (program: PoseProgram, progress: number) => {
  const { opacity, transform } = poseAt(program, progress);
  return {
    opacity,
    transform: transform.map(({ property, value }) => ({
      [property]: ANGLES.includes(property) ? `${value}rad` : value,
    })),
  };
};

/**
 * A program as the list of numbers that native code takes. Each value is
 * its property, how many points it has, their positions and their values.
 * A value that does not move has one point. The opacity comes first.
 */
export const encodeProgram = ({ opacity, transform }: PoseProgram) => {
  const numbers: number[] = [];
  for (const op of [opacity, ...transform]) {
    const input = op.input ?? [0];
    const output = op.output ?? [op.value ?? 0];
    numbers.push(CODES[op.property]!, input.length, ...input, ...output);
  }
  return numbers;
};

/** Whether two programs put the content in the same places. */
export const sameProgram = (a: PoseProgram | null, b: PoseProgram | null) => {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  const left = encodeProgram(a);
  const right = encodeProgram(b);
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
};
