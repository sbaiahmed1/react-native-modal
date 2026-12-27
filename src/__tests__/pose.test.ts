import { describe, expect, it } from '@jest/globals';
import { Animated } from 'react-native';

import {
  ANIMATION_NAMES,
  buildAnimatedStyle,
  compile,
  resolveAnimation,
} from '../animations';
import type { AnimationKind } from '../animations';
import {
  encodeProgram,
  poseAt,
  poseStyle,
  sameProgram,
  toProgram,
} from '../pose';

const SIZE = { width: 390, height: 844 };

// Past both ends too: an easing such as "ease-out-back" overshoots.
const PROGRESS = [-0.1, 0, 0.07, 0.25, 0.4, 0.5, 0.63, 0.8, 0.95, 1, 1.1];

const kindsOf = (name: string): AnimationKind[] =>
  name.includes('Out') ? ['out'] : name.includes('In') ? ['in'] : ['in', 'out'];

// What React Native's Animated gives on the JS driver, with angles in
// radians.
const valueOf = (node: unknown): number => {
  const value = (node as { __getValue: () => number | string }).__getValue();
  if (typeof value === 'number') {
    return value;
  }
  const amount = parseFloat(value);
  return value.endsWith('deg') ? (amount * Math.PI) / 180 : amount;
};

describe('pose', () => {
  it('gives what Animated gives, for the 62 animations', () => {
    let compared = 0;
    for (const name of ANIMATION_NAMES) {
      for (const kind of kindsOf(name)) {
        const compiled = resolveAnimation(name, kind, SIZE);
        const program = toProgram(compiled, kind, null);
        expect(program).not.toBeNull();

        for (const at of PROGRESS) {
          const animated = buildAnimatedStyle(
            new Animated.Value(at),
            compiled,
            kind,
            false
          );
          const pose = poseAt(program!, at);

          const opacity = animated.style.opacity;
          if (opacity === undefined) {
            // The style of the owner then decides: 1 without one.
            expect(pose.opacity).toBe(1);
          } else {
            expect(pose.opacity).toBeCloseTo(
              typeof opacity === 'number' ? opacity : valueOf(opacity),
              10
            );
          }

          expect(pose.transform.map(({ property }) => property)).toEqual(
            animated.transform.map((entry) => Object.keys(entry)[0])
          );
          animated.transform.forEach((entry, index) => {
            const expected = Object.values(entry)[0];
            const value =
              typeof expected === 'object' && expected !== null
                ? valueOf(expected)
                : typeof expected === 'string'
                  ? (parseFloat(expected) * Math.PI) / 180
                  : (expected as number);
            expect(pose.transform[index]!.value).toBeCloseTo(value, 10);
            compared += 1;
          });
        }
      }
    }
    expect(ANIMATION_NAMES).toHaveLength(62);
    expect(compared).toBeGreaterThan(900);
  });

  it('puts the transform of the owner last', () => {
    const compiled = resolveAnimation('zoomIn', 'in', SIZE);
    const program = toProgram(compiled, 'in', [
      { translateX: 12 },
      { rotate: '90deg' },
    ])!;
    const { transform } = poseAt(program, 1);
    expect(transform.slice(-2)).toEqual([
      { property: 'translateX', value: 12 },
      { property: 'rotate', value: Math.PI / 2 },
    ]);
  });

  it('writes angles as strings in a style', () => {
    const program = toProgram(
      compile({
        from: { rotate: '0deg', opacity: 0 },
        to: { rotate: '180deg' },
      }),
      'in',
      null
    )!;
    expect(poseStyle(program, 0.5)).toEqual({
      opacity: 0,
      transform: [{ rotate: `${Math.PI / 2}rad` }],
    });
  });

  it('takes the opacity of the owner when the animation has none', () => {
    const slide = resolveAnimation('slideInUp', 'in', SIZE);
    expect(poseAt(toProgram(slide, 'in', null, 0.5)!, 0.3).opacity).toBe(0.5);
    expect(poseAt(toProgram(slide, 'in', null)!, 0.3).opacity).toBe(1);
    // The animation wins, as it does in a style.
    const fade = resolveAnimation('fadeIn', 'in', SIZE);
    expect(poseAt(toProgram(fade, 'in', null, 0.5)!, 1).opacity).toBe(1);
    // An animated value cannot be sent to native code.
    expect(toProgram(slide, 'in', null, new Animated.Value(1))).toBeNull();
  });

  it('leaves to Animated an opacity of the owner that is no number', () => {
    const slide = resolveAnimation('slideInUp', 'in', SIZE);
    // A program with such a value in it would never be the same as itself.
    expect(toProgram(slide, 'in', null, NaN)).toBeNull();
    expect(toProgram(slide, 'in', null, Infinity)).toBeNull();
    expect(toProgram(slide, 'in', null, '0.5')).toBeNull();
  });

  it('encodes a program as numbers', () => {
    const program = toProgram(
      compile({
        from: { opacity: 0, translateY: 100 },
        to: { opacity: 1, translateY: 0 },
      }),
      'out',
      [{ scale: 2 }]
    )!;
    expect(encodeProgram(program)).toEqual([
      // opacity, reversed: an "out" animation plays from 1 down to 0.
      0, 2, 0, 1, 1, 0,
      // translateY
      12, 2, 0, 1, 0, 100,
      // The scale of the owner does not move.
      6, 1, 0, 2,
    ]);
    expect(sameProgram(program, { ...program })).toBe(true);
    expect(sameProgram(program, null)).toBe(false);
    expect(
      sameProgram(program, toProgram(compile({ from: {}, to: {} }), 'in', null))
    ).toBe(false);
  });

  it('leaves to Animated what native code cannot play', () => {
    const program = (definition: Parameters<typeof compile>[0]) =>
      toProgram(compile(definition), 'in', null);
    // A layout property, a color, and a percentage.
    expect(program({ from: { height: 0 }, to: { height: 200 } })).toBeNull();
    expect(
      program({
        from: { backgroundColor: 'red' },
        to: { backgroundColor: 'blue' },
      })
    ).toBeNull();
    expect(
      program({
        from: { translateY: '100%' as unknown as number },
        to: { translateY: '0%' as unknown as number },
      })
    ).toBeNull();
    // A style that does not move is fine: it stays a style.
    expect(
      program({
        style: { backgroundColor: 'red' },
        from: { opacity: 0 },
        to: { opacity: 1 },
      })
    ).not.toBeNull();
    // And so is the transform of the owner, unless it is not plain numbers.
    const fade = compile({ from: { opacity: 0 }, to: { opacity: 1 } });
    expect(toProgram(fade, 'in', [{ translateX: '50%' }])).toBeNull();
    expect(toProgram(fade, 'in', 'rotate(45deg)')).toBeNull();
  });
});
