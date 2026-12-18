import { describe, expect, it, jest } from '@jest/globals';
import { Animated, Easing } from 'react-native';

import {
  ANIMATION_NAMES,
  DEFAULT_EASING,
  EASINGS,
  buildAnimatedStyle,
  compile,
  needsJSDriver,
  resolveAnimation,
  sameAnimation,
} from '../animations';

const size = { width: 400, height: 800 };

// The current value of an interpolation, which the types keep private.
const read = (node: unknown) =>
  (node as { __getValue: () => number }).__getValue();

describe('animations', () => {
  it('has the 62 animations of react-native-animatable', () => {
    expect(ANIMATION_NAMES).toHaveLength(62);
    expect(new Set(ANIMATION_NAMES).size).toBe(62);
    for (const name of ANIMATION_NAMES) {
      const compiled = resolveAnimation(name, 'in', size);
      expect(Object.keys(compiled.ranges).length).toBeGreaterThan(0);
      for (const { inputRange, outputRange } of Object.values(
        compiled.ranges
      )) {
        expect(inputRange[0]).toBe(0);
        expect(inputRange[inputRange.length - 1]).toBe(1);
        expect(outputRange).toHaveLength(inputRange.length);
      }
    }
  });

  it('has 29 named easings and uses "ease" by default', () => {
    expect(Object.keys(EASINGS)).toHaveLength(29);
    expect(DEFAULT_EASING).toBe(EASINGS.ease);
    expect(resolveAnimation('slideInUp', 'in', size).easing).toBe(EASINGS.ease);
    expect(resolveAnimation('flipInX', 'in', size).easing).toBe(
      EASINGS['ease-in']
    );
    expect(compile({ from: {}, to: {}, easing: 'ease-out-back' }).easing).toBe(
      EASINGS['ease-out-back']
    );
    expect(compile({ from: {}, to: {}, easing: Easing.linear }).easing).toBe(
      Easing.linear
    );
  });

  it('slides over the size of the window', () => {
    expect(resolveAnimation('slideInUp', 'in', size).ranges).toEqual({
      translateY: { inputRange: [0, 1], outputRange: [800, 0] },
    });
    expect(resolveAnimation('slideOutLeft', 'out', size).ranges).toEqual({
      translateX: { inputRange: [0, 1], outputRange: [0, -400] },
    });
  });

  it('orders the properties by first appearance', () => {
    expect(resolveAnimation('zoomInDown', 'in', size).order).toEqual([
      'opacity',
      'scale',
      'translateY',
    ]);
    expect(resolveAnimation('flipInX', 'in', size).order).toEqual([
      'perspective',
      'opacity',
      'rotateX',
    ]);
    expect(resolveAnimation('flipInX', 'in', size).fixed).toEqual({
      perspective: 400,
    });
  });

  it('holds a property outside of its keyframes', () => {
    expect(resolveAnimation('bounceInUp', 'in', size).ranges.opacity).toEqual({
      inputRange: [0, 0.6, 1],
      outputRange: [0, 1, 1],
    });
    const compiled = compile({
      from: { opacity: 0, translateY: 50 },
      to: { opacity: 1 },
    });
    expect(compiled.ranges.translateY).toBeUndefined();
    expect(compiled.fixed).toEqual({ translateY: 50 });
  });

  it('reads transform arrays and prefers a number over from and to', () => {
    const compiled = compile({
      from: { transform: [{ scale: 0 }, { rotate: '0deg' }] },
      0: { transform: [{ scale: 0.5 }, { rotate: '0deg' }] },
      to: { transform: [{ scale: 1 }, { rotate: '90deg' }] },
    });
    expect(compiled.order).toEqual(['scale', 'rotate']);
    expect(compiled.ranges.scale!.outputRange).toEqual([0.5, 1]);
  });

  it('needs the JS driver for anything but opacity and transforms', () => {
    expect(needsJSDriver('lightSpeedIn')).toBe(false);
    expect(needsJSDriver({ from: { opacity: 0 }, to: { opacity: 1 } })).toBe(
      false
    );
    expect(needsJSDriver({ from: { height: 0 }, to: { height: 200 } })).toBe(
      true
    );
    expect(
      needsJSDriver({
        from: { backgroundColor: '#000', borderRadius: 0 },
        to: { backgroundColor: '#fff', borderRadius: 8 },
      })
    ).toBe(false);
    // A property that does not change is not animated.
    expect(
      needsJSDriver({ from: { opacity: 0, height: 10 }, to: { opacity: 1 } })
    ).toBe(false);
  });

  it('builds transforms in order and leaves out what native cannot run', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const progress = new Animated.Value(0);
    const compiled = compile({
      style: { perspective: 400 },
      from: { height: 0, rotateX: '90deg', opacity: 0 },
      to: { height: 100, rotateX: '0deg', opacity: 1 },
    });

    const js = buildAnimatedStyle(progress, compiled, 'in', false);
    expect(js.transform.map((entry) => Object.keys(entry)[0])).toEqual([
      'perspective',
      'rotateX',
    ]);
    expect(Object.keys(js.style)).toEqual(['height', 'opacity']);
    expect(warn).not.toHaveBeenCalled();

    const native = buildAnimatedStyle(progress, compiled, 'in', true);
    expect(Object.keys(native.style)).toEqual(['opacity']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('plays an out animation as progress goes from 1 to 0', () => {
    const progress = new Animated.Value(1);
    const compiled = resolveAnimation('zoomOut', 'out', size);
    const { style, transform } = buildAnimatedStyle(
      progress,
      compiled,
      'out',
      false
    );
    const opacity = style.opacity;
    const scale = transform[0]!.scale;
    expect(read(opacity)).toBe(1);
    expect(read(scale)).toBe(1);
    progress.setValue(0.5);
    expect(read(scale)).toBeCloseTo(0.3);
    progress.setValue(0);
    expect(read(opacity)).toBe(0);
    expect(read(scale)).toBe(0);
  });

  it('compares animations by content', () => {
    const easing = (value: number) => value;
    expect(sameAnimation('fadeIn', 'fadeIn')).toBe(true);
    expect(sameAnimation('fadeIn', 'fadeOut')).toBe(false);
    expect(
      sameAnimation(
        { from: { opacity: 0, transform: [{ scale: 0 }] }, easing },
        { from: { opacity: 0, transform: [{ scale: 0 }] }, easing }
      )
    ).toBe(true);
    expect(
      sameAnimation({ from: { opacity: 0 } }, { from: { opacity: 0.5 } })
    ).toBe(false);
    expect(
      sameAnimation({ from: {}, easing }, { from: {}, easing: () => 0 })
    ).toBe(false);
  });
});
