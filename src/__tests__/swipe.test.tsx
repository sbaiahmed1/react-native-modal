import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import type { PanResponderGestureState } from 'react-native';

import Modal from '../index';
import type { ModalProps } from '../index';
import { contentOf, touch } from '../__fixtures__/gesture';

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

// Long enough for the presentation timeout and a 300 ms animation.
const SETTLE = 1000;

// The window of the Jest preset.
const HEIGHT = 1334;

const content = <Text>content</Text>;

const realRequestAnimationFrame = global.requestAnimationFrame;

beforeEach(() => {
  jest.useFakeTimers();
  global.requestAnimationFrame = (callback) =>
    setTimeout(() => callback(Date.now()), 16) as unknown as number;
});

afterEach(() => {
  global.requestAnimationFrame = realRequestAnimationFrame;
  jest.useRealTimers();
});

/** The swipe callbacks, recorded in the order they are called. */
const record = () => {
  const calls: string[] = [];
  const states: PanResponderGestureState[] = [];
  const shown: number[] = [];
  const props: Partial<ModalProps> = {
    onSwipeStart: (gestureState) => {
      calls.push('start');
      states.push(gestureState);
    },
    onSwipeMove: (percentage, gestureState) => {
      calls.push('move');
      shown.push(percentage);
      states.push(gestureState);
    },
    onSwipeComplete: ({ swipingDirection }, gestureState) => {
      calls.push(`complete ${swipingDirection}`);
      states.push(gestureState);
    },
    onSwipeCancel: (gestureState) => {
      calls.push('cancel');
      states.push(gestureState);
    },
  };
  return { calls, states, shown, props };
};

/** Shows a modal that animates on the JS thread, so that the tree moves. */
const show = async (props: Partial<ModalProps>) => {
  await render(
    <Modal isVisible useNativeDriver={false} {...props}>
      {content}
    </Modal>
  );
  await advance(SETTLE);
};

const transformOf = () =>
  (StyleSheet.flatten(contentOf().props.style).transform ?? []) as {
    [property: string]: number;
  }[];

const offset = () => {
  const [x, y] = transformOf();
  return { x: x?.translateX, y: y?.translateY };
};

// The spring that puts the content back ends a hair away from zero.
const expectBackInPlace = () => {
  const { x, y } = offset();
  expect(x).toBeCloseTo(0, 2);
  expect(y).toBeCloseTo(0, 2);
};

describe('swipe', () => {
  it('starts and cancels a swipe on a tap', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    expect(await finger.down()).toBe(true);
    await finger.up();
    expect(calls).toEqual(['start', 'cancel']);
  });

  it('has no swipe handlers without swipeDirection', async () => {
    await show({});
    expect(() => contentOf()).toThrow();
  });

  it('follows the finger and reports how much is shown', async () => {
    const { calls, shown, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    expect(offset()).toEqual({ x: 0, y: 50 });
    await finger.move({ x: 130, y: 400 });
    // Only the axis of the swipe moves.
    expect(offset()).toEqual({ x: 0, y: 200 });
    expect(calls).toEqual(['start', 'move', 'move']);
    expect(shown[0]).toBeCloseTo(1 - 50 / (HEIGHT - 200));
    expect(shown[1]).toBeCloseTo(1 - 200 / (HEIGHT - 200));
  });

  it('completes a swipe that went past the threshold', async () => {
    const { calls, states, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 301 });
    expect(states[states.length - 1]!.dy).toBe(101);
    await finger.up();
    expect(calls).toEqual(['start', 'move', 'complete down']);
  });

  it('cancels a swipe that stopped at the threshold', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 300 });
    await finger.up();
    expect(calls).toEqual(['start', 'move', 'cancel']);
    // The content goes back in place.
    await advance(SETTLE);
    expectBackInPlace();
  });

  it('cancels every swipe without onSwipeComplete', async () => {
    const { calls, props } = record();
    await show({
      swipeDirection: 'down',
      ...props,
      onSwipeComplete: undefined,
    });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.up();
    expect(calls).toEqual(['start', 'move', 'cancel']);
  });

  it('calls the deprecated onSwipe without arguments', async () => {
    const onSwipe = jest.fn();
    await show({ swipeDirection: 'down', onSwipe });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.up();
    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith();
  });

  it('puts the content back when the owner keeps the modal open', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.up();
    expect(calls).toEqual(['start', 'move', 'complete down']);
    // The content waits where the finger left it.
    expect(offset()).toEqual({ x: 0, y: 300 });
    await advance(SETTLE);
    expectBackInPlace();
  });

  it('leaves in the direction of the swipe when the owner hides it', async () => {
    const lifecycle: string[] = [];
    const tree = (isVisible: boolean) => (
      <Modal
        isVisible={isVisible}
        useNativeDriver={false}
        swipeDirection="down"
        animationOut="fadeOut"
        onSwipeComplete={() => lifecycle.push('complete')}
        onModalWillHide={() => lifecycle.push('willHide')}
        onModalHide={() => lifecycle.push('hide')}
      >
        {content}
      </Modal>
    );
    await render(tree(true));
    await advance(SETTLE);

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.up();
    await screen.rerender(tree(false));
    expect(lifecycle).toEqual(['complete', 'willHide']);

    await advance(150);
    const transform = transformOf();
    // The drag offset stays, and a slide down plays in place of the fade.
    expect(transform[1]).toEqual({ translateY: 300 });
    expect(transform[2]!.translateY).toBeGreaterThan(0);
    expect(StyleSheet.flatten(contentOf().props.style).opacity).toBeUndefined();

    await advance(SETTLE);
    expect(lifecycle).toEqual(['complete', 'willHide', 'hide']);
    expect(screen.queryByText('content')).toBeNull();
  });

  it('does not move to a side that is not allowed', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 400 });
    await finger.down();
    await finger.move({ x: 100, y: 200 });
    expect(offset()).toEqual({ x: 0, y: 0 });
    await finger.up();
    expect(calls).toEqual(['start', 'cancel']);
  });

  it('keeps the direction of the first move', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: ['down', 'right'], ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 110, y: 205 });
    expect(offset()).toEqual({ x: 10, y: 0 });
    // Further down than right, but the swipe began to the right.
    await finger.move({ x: 150, y: 600 });
    expect(offset()).toEqual({ x: 50, y: 0 });
    await finger.up();
    expect(calls).toEqual(['start', 'move', 'move', 'cancel']);
  });

  it('stops where the finger crossed back over the start', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 260 });
    await finger.move({ x: 100, y: 150 });
    expect(offset()).toEqual({ x: 0, y: 60 });
    await finger.move({ x: 100, y: 230 });
    expect(offset()).toEqual({ x: 0, y: 30 });
    expect(calls).toEqual(['start', 'move', 'move']);
  });

  it('claims a move after panResponderThreshold', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });
    const handlers = contentOf().props;

    // A child has the touch: the modal is only asked on moves.
    const finger = touch({ x: 100, y: 200 });
    expect(await finger.move({ x: 100, y: 203 })).toBe(false);
    expect(calls).toEqual([]);
    expect(await finger.move({ x: 100, y: 204 })).toBe(true);
    expect(calls).toEqual(['start']);
    // The offset counts from where the modal claimed the touch.
    await finger.move({ x: 100, y: 254 });
    expect(offset()).toEqual({ x: 0, y: 50 });
    expect(handlers.onResponderTerminationRequest({})).toBe(true);
  });

  it('leaves moves to the children with propagateSwipe', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', propagateSwipe: true, ...props });

    const finger = touch({ x: 100, y: 200 });
    expect(await finger.move({ x: 100, y: 300 })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('asks a propagateSwipe function on each touch', async () => {
    const propagateSwipe = jest.fn(
      (_event: unknown, gestureState: PanResponderGestureState) =>
        gestureState.dy < 50
    );
    await show({ swipeDirection: 'down', propagateSwipe });

    const finger = touch({ x: 100, y: 200 });
    expect(await finger.move({ x: 100, y: 230 })).toBe(false);
    expect(await finger.move({ x: 100, y: 260 })).toBe(true);
    expect(propagateSwipe).toHaveBeenCalledTimes(2);
  });

  it('lets scrolled content scroll back before it swipes', async () => {
    const scrollTo = jest.fn();
    await show({
      swipeDirection: 'down',
      propagateSwipe: true,
      scrollTo,
      scrollOffset: 120,
      scrollOffsetMax: 400,
    });

    const finger = touch({ x: 100, y: 200 });
    expect(await finger.down()).toBe(false);
  });

  it('scrolls the content on the side that is not allowed', async () => {
    const scrollTo = jest.fn();
    await show({ swipeDirection: 'down', scrollTo, scrollOffsetMax: 100 });

    const finger = touch({ x: 100, y: 400 });
    await finger.down();
    await finger.move({ x: 100, y: 340 });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 60, animated: false });
    // Past the end, the content resists.
    await finger.move({ x: 100, y: 200 });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 150, animated: false });
    expect(offset()).toEqual({ x: 0, y: 0 });
  });

  it('cancels when another view takes the touch', async () => {
    const { calls, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.terminate();
    expect(calls).toEqual(['start', 'move', 'cancel']);
    await advance(SETTLE);
    expectBackInPlace();
  });

  it('ignores a swipe while the modal animates in', async () => {
    const { calls, props } = record();
    await render(
      <Modal isVisible useNativeDriver={false} swipeDirection="down" {...props}>
        {content}
      </Modal>
    );
    await advance(200);

    const finger = touch({ x: 100, y: 200 });
    expect(await finger.down()).toBe(false);
    expect(await finger.move({ x: 100, y: 300 })).toBe(false);
    expect(calls).toEqual([]);
  });

  it('gives every callback the same gesture state', async () => {
    const { states, props } = record();
    await show({ swipeDirection: 'down', ...props });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 500 });
    await finger.up();
    expect(states).toHaveLength(3);
    expect(new Set(states).size).toBe(1);
    // PanResponder clears it once the touch is over.
    expect(states[0]!.dy).toBe(0);
  });
});
