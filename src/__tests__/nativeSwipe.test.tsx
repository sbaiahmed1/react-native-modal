import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { useLayoutEffect } from 'react';
import { act, render, screen } from '@testing-library/react-native';
import {
  DeviceEventEmitter,
  NativeModules,
  StyleSheet,
  Text,
} from 'react-native';

import Modal, { setNativeEngine } from '../index';
import type { ModalProps } from '../index';
import { setNativeDriver } from '../native';
import type { NativeDriver, PlayResult } from '../native';
import { encodeProgram, toProgram } from '../pose';
import { resolveAnimation } from '../animations';
import { contentOf, touch } from '../__fixtures__/gesture';

// The views of the Jest preset have no native handle. Every view gets the
// same one, unless a test asks to tell the views apart: each view then gets
// a handle of its own.
const VIEW_TAG = 42;
const mockTags = {
  distinct: false,
  next: 100,
  known: new WeakMap<object, number>(),
};
jest.mock('react-native/Libraries/ReactNative/RendererProxy', () => ({
  ...(jest.requireActual(
    'react-native/Libraries/ReactNative/RendererProxy'
  ) as object),
  // Like the real one, it gives a number back as it is.
  findNodeHandle: (view: unknown) => {
    if (typeof view === 'number') {
      return view;
    }
    if (view == null) {
      return null;
    }
    if (!mockTags.distinct) {
      return 42;
    }
    let tag = mockTags.known.get(view as object);
    if (tag === undefined) {
      tag = mockTags.next++;
      mockTags.known.set(view as object, tag);
    }
    return tag;
  },
}));

type Mock = jest.Mock<(...args: any[]) => any>;

const native = NativeModules.NativeAnimatedModule as {
  [method: string]: Mock;
};

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

const SETTLE = 1000;
const WIDTH = 750;
const HEIGHT = 1334;

const content = <Text>content</Text>;

const realRequestAnimationFrame = global.requestAnimationFrame;

/** A driver that records what the modal asks of native code. */
const fakeDriver = (
  options: {
    left?: { offset: number; shown: number };
    // Whether native code places the content itself.
    poses?: boolean;
    // Whether the app has the native view of the layer.
    layer?: boolean;
  } = {}
) => {
  const calls: string[] = [];
  const begin = jest.fn<NativeDriver['begin']>(() => {
    calls.push('begin');
    return true;
  });
  const end = jest.fn<NativeDriver['end']>(() => {
    calls.push('end');
    return options.left ?? null;
  });
  // The callbacks of the entrances and exits that native code was asked to
  // play, in order.
  const ends: ((result: PlayResult) => void)[] = [];
  const play = jest.fn<NativeDriver['play']>((_viewTag, _options, onEnd) => {
    ends.push(onEnd);
  });
  const stop = jest.fn<NativeDriver['stop']>();
  const elapsed = jest.fn<NativeDriver['elapsed']>(() => 0);
  const pose = jest.fn<NativeDriver['pose']>();
  const driver: NativeDriver = {
    poses: options.poses ?? false,
    layer: options.layer ?? false,
    pose,
    progressEvent: 'onFakeProgress',
    swipeEvent: 'onFakeSwipe',
    play,
    stop,
    elapsed,
    probe: () => calls.push('probe'),
    watch: (viewTag) => calls.push(`watch ${viewTag}`),
    unwatch: (viewTag) => calls.push(`unwatch ${viewTag}`),
    begin,
    end,
  };
  return { driver, calls, begin, end, play, stop, elapsed, ends, pose };
};

/** The values that the swipe event of the driver is attached to. */
const attached = () =>
  native
    .addAnimatedEventToView!.mock.calls.filter(
      ([, eventName]) => eventName === 'onFakeSwipe'
    )
    .map(([viewTag, , mapping]) => ({
      viewTag: viewTag as number,
      path: (mapping.nativeEventPath as string[]).join('.'),
      tag: mapping.animatedValueTag as number,
    }));

const detached = () =>
  native
    .removeAnimatedEventFromView!.mock.calls.filter(
      ([, eventName]) => eventName === 'onFakeSwipe'
    )
    .map(([, , tag]) => tag as number);

/** What JavaScript set on a native value. */
const valuesSetOn = (tag: number) =>
  native
    .setAnimatedNodeValue!.mock.calls.filter(([nodeTag]) => nodeTag === tag)
    .map(([, value]) => value as number);

const show = async (props: Partial<ModalProps> = {}) => {
  await render(
    <Modal isVisible swipeDirection="down" {...props}>
      {content}
    </Modal>
  );
  await advance(SETTLE);
};

/**
 * One swipe during which native code sends an event: the modal then knows
 * that the driver works in this app.
 */
const verify = async () => {
  const finger = touch({ x: 100, y: 200 });
  await finger.down();
  await finger.move({ x: 100, y: 220 });
  const probe = attached().find(({ path }) => path === 'offset')!;
  await act(async () => {
    DeviceEventEmitter.emit('onAnimatedValueUpdate', {
      tag: probe.tag,
      value: 20,
      offset: 0,
    });
  });
  await finger.up();
  await advance(SETTLE);
  jest.clearAllMocks();
};

beforeEach(() => {
  jest.useFakeTimers();
  global.requestAnimationFrame = (callback) =>
    setTimeout(() => callback(Date.now()), 16) as unknown as number;
  jest.clearAllMocks();
});

afterEach(() => {
  setNativeDriver(null);
  setNativeEngine(true);
  mockTags.distinct = false;
  mockTags.next = 100;
  mockTags.known = new WeakMap();
  global.requestAnimationFrame = realRequestAnimationFrame;
  jest.useRealTimers();
});

describe('native swipe', () => {
  it('asks nothing of native code without a driver', async () => {
    await show();
    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 300 });
    await finger.up();
    expect(attached()).toEqual([]);
    expect(contentOf().props.ref).toBeUndefined();
  });

  it('asks nothing of native code when it is turned off', async () => {
    const { driver, calls } = fakeDriver();
    setNativeDriver(driver);
    setNativeEngine(false);
    await show();
    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.up();
    expect(calls).toEqual([]);
  });

  it('watches the content while a swipeable modal is shown', async () => {
    const { driver, calls } = fakeDriver();
    setNativeDriver(driver);
    await show();
    expect(calls).toEqual(['probe', `watch ${VIEW_TAG}`]);

    await screen.rerender(
      <Modal isVisible={false} swipeDirection="down">
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual([
      'probe',
      `watch ${VIEW_TAG}`,
      `unwatch ${VIEW_TAG}`,
    ]);
  });

  it('leaves alone a modal that cannot be swiped', async () => {
    const { driver, calls } = fakeDriver();
    setNativeDriver(driver);
    await show({ swipeDirection: undefined });
    // It checks native code once, and watches no touch.
    expect(calls).toEqual(['probe']);
  });

  it('leaves alone a modal that animates in JavaScript', async () => {
    const { driver, calls } = fakeDriver();
    setNativeDriver(driver);
    await show({ useNativeDriver: false });
    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.up();
    expect(calls).toEqual([]);
    expect(contentOf().props.ref).toBeUndefined();
  });

  it('keeps the first swipe in JavaScript, and checks native code with it', async () => {
    const { driver, calls, begin } = fakeDriver({
      left: { offset: 150, shown: 0.5 },
    });
    setNativeDriver(driver);
    const onSwipeMove = jest.fn();
    await show({ onSwipeMove });
    jest.clearAllMocks();
    calls.length = 0;

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    expect(begin).toHaveBeenCalledWith(VIEW_TAG, {
      direction: 'down',
      x0: 100,
      y0: 200,
      width: WIDTH,
      height: HEIGHT,
      timestamp: finger.time,
    });
    // The event only moves a value that nothing shows.
    expect(attached()).toHaveLength(1);
    const probe = attached()[0]!;
    expect(probe).toMatchObject({ viewTag: VIEW_TAG, path: 'offset' });

    await finger.move({ x: 100, y: 350 });
    await finger.up();
    expect(calls).toEqual(['begin', 'end']);
    expect(detached()).toEqual([probe.tag]);
    // JavaScript moved the content at every move, as without a driver.
    const written = native.setAnimatedNodeValue!.mock.calls.map(
      ([, value]) => value
    );
    expect(written).toEqual(expect.arrayContaining([50, 150]));
    expect(valuesSetOn(probe.tag)).toEqual([]);
    expect(onSwipeMove).toHaveBeenCalledTimes(2);
  });

  it('lets native code move the content once it has seen it work', async () => {
    const { driver, calls, begin } = fakeDriver({
      left: { offset: 180, shown: 0.8 },
    });
    setNativeDriver(driver);
    const moves: number[] = [];
    const order: string[] = [];
    await show({
      onSwipeStart: () => order.push('start'),
      onSwipeMove: (shown) => {
        order.push('move');
        moves.push(shown);
      },
      onSwipeComplete: ({ swipingDirection }) =>
        order.push(`complete ${swipingDirection}`),
      onSwipeCancel: () => order.push('cancel'),
    });
    await verify();
    calls.length = 0;
    order.length = 0;
    moves.length = 0;

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    expect(begin).toHaveBeenCalledTimes(1);
    // The event moves the content and dims the backdrop.
    const [offset, shown] = attached();
    expect(attached()).toHaveLength(2);
    expect(offset).toMatchObject({ viewTag: VIEW_TAG, path: 'offset' });
    expect(shown).toMatchObject({ viewTag: VIEW_TAG, path: 'shown' });
    // The first move is set from JavaScript too.
    expect(valuesSetOn(offset!.tag)).toEqual([50]);
    expect(valuesSetOn(shown!.tag)).toEqual([1 - 50 / (HEIGHT - 200)]);

    await finger.move({ x: 100, y: 300 });
    await finger.move({ x: 100, y: 380 });
    // After that, JavaScript sets nothing: native code does.
    expect(valuesSetOn(offset!.tag)).toEqual([50]);
    expect(valuesSetOn(shown!.tag)).toHaveLength(1);
    // The callbacks do not change.
    expect(order).toEqual(['start', 'move', 'move', 'move']);
    expect(moves[2]).toBeCloseTo(1 - 180 / (HEIGHT - 200));

    await finger.up();
    expect(calls).toEqual(['begin', 'end']);
    expect(detached()).toEqual([offset!.tag, shown!.tag]);
    // JavaScript takes the values where native code left them.
    expect(valuesSetOn(offset!.tag)).toEqual([50, 180]);
    expect(valuesSetOn(shown!.tag)).toEqual([1 - 50 / (HEIGHT - 200), 0.8]);
    expect(order).toEqual(['start', 'move', 'move', 'move', 'complete down']);
  });

  it('listens to the values while native code moves them', async () => {
    const { driver } = fakeDriver({ left: { offset: 60, shown: 0.9 } });
    setNativeDriver(driver);
    await show();
    await verify();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 260 });
    // React Native then tells JavaScript where the values are, so that a
    // render during the swipe does not put the content back.
    const tags = attached().map(({ tag }) => tag);
    const listened = native.startListeningToAnimatedNodeValue!.mock.calls.map(
      ([tag]) => tag
    );
    expect(listened).toEqual(expect.arrayContaining(tags));

    await finger.up();
    const stopped = native.stopListeningToAnimatedNodeValue!.mock.calls.map(
      ([tag]) => tag
    );
    expect(stopped).toEqual(expect.arrayContaining(tags));
  });

  it('asks for the position again when the owner renders during a swipe', async () => {
    const { driver, begin } = fakeDriver({ left: { offset: 60, shown: 0.9 } });
    setNativeDriver(driver);
    await show();
    await verify();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 260 });
    expect(begin).toHaveBeenCalledTimes(1);

    await screen.rerender(
      <Modal isVisible swipeDirection="down" backdropOpacity={0.5}>
        {content}
      </Modal>
    );
    expect(begin).toHaveBeenCalledTimes(2);
    expect(begin.mock.calls[1]).toEqual(begin.mock.calls[0]);

    await finger.up();
    await screen.rerender(
      <Modal isVisible swipeDirection="down" backdropOpacity={0.6}>
        {content}
      </Modal>
    );
    expect(begin).toHaveBeenCalledTimes(2);
  });

  it('detaches the event before the content springs back', async () => {
    const { driver } = fakeDriver({ left: { offset: 60, shown: 0.9 } });
    setNativeDriver(driver);
    await show();
    await verify();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 260 });
    await finger.up();
    const detach = native.removeAnimatedEventFromView!.mock.invocationCallOrder;
    const spring = native.startAnimatingNode!.mock.invocationCallOrder;
    expect(detach).toHaveLength(2);
    expect(spring.length).toBeGreaterThan(0);
    expect(Math.max(...detach)).toBeLessThan(Math.min(...spring));
  });

  it('uses the values of JavaScript when native code moved nothing', async () => {
    const { driver } = fakeDriver({ left: undefined });
    setNativeDriver(driver);
    await show();
    await verify();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.move({ x: 100, y: 330 });
    const [offset] = attached();
    await finger.up();
    expect(valuesSetOn(offset!.tag)).toEqual([50, 130]);
  });

  it('follows in JavaScript when native code does not see the touch', async () => {
    const { driver, calls, begin } = fakeDriver();
    setNativeDriver(driver);
    await show();
    await verify();
    calls.length = 0;
    begin.mockImplementation(() => {
      calls.push('begin');
      return false;
    });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.move({ x: 100, y: 300 });
    await finger.up();
    // Asked once for the touch, and not again.
    expect(calls).toEqual(['begin']);
    expect(attached()).toEqual([]);
    const written = native.setAnimatedNodeValue!.mock.calls.map(
      ([, value]) => value
    );
    expect(written).toEqual(expect.arrayContaining([50, 100]));
  });

  it('follows in JavaScript when the driver throws', async () => {
    const { driver, begin } = fakeDriver();
    setNativeDriver(driver);
    await show();
    await verify();
    begin.mockImplementation(() => {
      throw new Error('no native module');
    });

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.move({ x: 100, y: 300 });
    expect(attached()).toEqual([]);
    const written = native.setAnimatedNodeValue!.mock.calls.map(
      ([, value]) => value
    );
    expect(written).toEqual(expect.arrayContaining([50, 100]));
  });

  it('dims the backdrop from JavaScript when it is on the JS driver', async () => {
    const { driver } = fakeDriver({ left: { offset: 100, shown: 0.9 } });
    setNativeDriver(driver);
    await show({
      useNativeDriverForBackdrop: false,
      backdropTestID: 'backdrop',
    });
    await verify();
    // The view that fades, inside the backdrop that is pressed.
    const dimmed = () =>
      StyleSheet.flatten(
        screen
          .getByTestId('backdrop')
          .children.map((child) =>
            typeof child === 'string' ? null : child.props.style
          )
      ).opacity as number;
    const atRest = dimmed();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    expect(attached().map(({ path }) => path)).toEqual(['offset']);
    const [offset] = attached();
    await finger.move({ x: 100, y: 300 });
    expect(valuesSetOn(offset!.tag)).toEqual([50]);
    // JavaScript dims the backdrop on every move: no event does it.
    expect(dimmed()).toBeCloseTo(atRest * (1 - 100 / (HEIGHT - 200)));
  });

  it('takes the swipe back when a second finger lands', async () => {
    const { driver, calls } = fakeDriver({ left: { offset: 80, shown: 0.9 } });
    setNativeDriver(driver);
    await show();
    await verify();
    calls.length = 0;

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    const [offset] = attached();
    await finger.move({ x: 100, y: 300 }, 2);
    expect(calls).toEqual(['begin', 'end']);
    // Where native code left the content, then where JavaScript puts it.
    expect(valuesSetOn(offset!.tag)).toEqual([50, 80, 100]);
    await finger.move({ x: 100, y: 320 }, 2);
    expect(valuesSetOn(offset!.tag)).toEqual([50, 80, 100, 120]);
    expect(calls).toEqual(['begin', 'end']);
  });

  it('takes the swipe back when a second finger comes and goes between two moves', async () => {
    const { driver, calls } = fakeDriver({ left: { offset: 80, shown: 0.9 } });
    setNativeDriver(driver);
    await show();
    await verify();
    calls.length = 0;

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    const [offset] = attached();
    // Native code stops following when a second finger lands. No move tells
    // JavaScript about that finger: it is gone before the next one.
    await finger.add();
    expect(calls).toEqual(['begin', 'end']);
    // JavaScript takes the content where native code left it.
    expect(valuesSetOn(offset!.tag)).toEqual([50, 80]);
    await finger.lift();
    // One finger again, and JavaScript moves the content.
    await finger.move({ x: 100, y: 300 });
    expect(valuesSetOn(offset!.tag)).toEqual([50, 80, 100]);
    await finger.move({ x: 100, y: 320 });
    expect(valuesSetOn(offset!.tag)).toEqual([50, 80, 100, 120]);
    expect(calls).toEqual(['begin', 'end']);
  });

  it('puts the values of a swipe back while the content is still there', async () => {
    const { driver } = fakeDriver({ left: { offset: 180, shown: 0.8 } });
    setNativeDriver(driver);
    // When a view goes away, React Native reads its native values, and
    // writes what it read into JavaScript a moment later. A value that is
    // only set back after that gets the end of the swipe again, and the
    // modal opens there the next time. So: what is set, and is the content
    // still on screen then?
    let mounted = false;
    const Content = () => {
      useLayoutEffect(() => {
        mounted = true;
        return () => {
          mounted = false;
        };
      }, []);
      return content;
    };
    const writes: { tag: number; value: number; mounted: boolean }[] = [];
    native.setAnimatedNodeValue!.mockImplementation((tag, value) => {
      writes.push({ tag, value, mounted });
    });

    const tree = (isVisible: boolean) => (
      <Modal isVisible={isVisible} swipeDirection="down">
        <Content />
      </Modal>
    );
    const view = await render(tree(true));
    await advance(SETTLE);
    await verify();

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await finger.move({ x: 100, y: 380 });
    await finger.up();
    const [offset, shown] = attached();
    // The swipe left the content 180 points down, and the owner hides it.
    expect(writes.filter(({ tag }) => tag === offset!.tag).at(-1)).toEqual({
      tag: offset!.tag,
      value: 180,
      mounted: true,
    });
    await view.rerender(tree(false));
    await advance(SETTLE);
    expect(screen.queryByText('content')).toBeNull();

    const lastWhileMounted = (tag: number) =>
      writes.filter((write) => write.tag === tag && write.mounted).at(-1)
        ?.value;
    expect(lastWhileMounted(offset!.tag)).toBe(0);
    expect(lastWhileMounted(shown!.tag)).toBe(1);

    native.setAnimatedNodeValue!.mockReset();
  });

  it('takes the swipe back when the modal is removed', async () => {
    const { driver, calls } = fakeDriver();
    setNativeDriver(driver);
    await show();
    await verify();
    calls.length = 0;

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 250 });
    await screen.unmount();
    expect(calls).toEqual(['begin', 'end', `unwatch ${VIEW_TAG}`]);
    expect(detached()).toHaveLength(2);
  });

  it('gives up on a driver that moves nothing', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    // Native code says it moved the content, but no event ever arrives.
    const { driver, begin } = fakeDriver({ left: { offset: 50, shown: 1 } });
    setNativeDriver(driver);
    await show();

    for (let swipe = 0; swipe < 5; swipe++) {
      const finger = touch({ x: 100, y: 200 });
      await finger.down();
      await finger.move({ x: 100, y: 250 });
      await finger.up();
      await advance(SETTLE);
    }
    expect(begin).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('keeps the ref of the owner on the content', async () => {
    const { driver } = fakeDriver();
    setNativeDriver(driver);
    const ref = { current: null as unknown };
    await show({ ref } as Partial<ModalProps>);
    expect(ref.current).not.toBeNull();
  });
});

/** Answers the check that the modal makes of native code, once per app. */
const answerProbe = async () => {
  const call = native.addAnimatedEventToView!.mock.calls.find(
    ([viewTag, eventName, mapping]) =>
      viewTag === -1 &&
      eventName === 'onFakeProgress' &&
      mapping.nativeEventPath[0] === 'progress'
  )!;
  await act(async () => {
    DeviceEventEmitter.emit('onAnimatedValueUpdate', {
      tag: call[2].animatedValueTag,
      value: 1,
      offset: 0,
    });
  });
};

describe('native entrance and exit', () => {
  const lifecycle = () => {
    const calls: string[] = [];
    const props: Partial<ModalProps> = {
      onModalWillShow: () => calls.push('willShow'),
      onModalShow: () => calls.push('show'),
      onModalWillHide: () => calls.push('willHide'),
      onModalHide: () => calls.push('hide'),
    };
    return { calls, props };
  };

  /** Mounts a hidden modal, and lets it see that native code works. */
  const mount = async (props: Partial<ModalProps> = {}) => {
    const tree = (isVisible: boolean) => (
      <Modal isVisible={isVisible} {...props}>
        {content}
      </Modal>
    );
    await render(tree(false));
    await answerProbe();
    return {
      open: () => screen.rerender(tree(true)),
      close: () => screen.rerender(tree(false)),
    };
  };

  it('animates in JavaScript until it has seen native code work', async () => {
    const { driver, play } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    await render(
      <Modal isVisible {...props}>
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(play).not.toHaveBeenCalled();
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('lets native code play a first entrance that has not begun yet', async () => {
    const { driver, play, ends } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    // The modal is shown from the start of the app. The entrance waits for
    // the native modal to be on screen, and the check of native code is on
    // its way.
    await render(
      <Modal isVisible {...props}>
        {content}
      </Modal>
    );
    expect(play).not.toHaveBeenCalled();

    // The check comes back before the entrance has begun.
    await answerProbe();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]![1]).toMatchObject({
      from: 0,
      to: 1,
      duration: 300,
      wait: 150,
    });
    await advance(SETTLE);
    expect(native.startAnimatingNode).not.toHaveBeenCalled();
    expect(calls).toEqual(['willShow']);
    await act(async () => ends[0]!('finished'));
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('does not start the wait over when the check comes back', async () => {
    const { driver, play } = fakeDriver();
    setNativeDriver(driver);
    await render(<Modal isVisible>{content}</Modal>);
    // The native modal is not on screen yet, and the check of native code
    // comes back late: 100 of the 150 ms of the wait are gone.
    await advance(100);
    await answerProbe();
    expect(play).toHaveBeenCalledTimes(1);
    // Native code waits for what is left, not for 150 ms more.
    expect(play.mock.calls[0]![1]).toMatchObject({ from: 0, to: 1, wait: 50 });
  });

  it('keeps a first entrance in JavaScript once it has begun there', async () => {
    const { driver, play } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    await render(
      <Modal isVisible {...props}>
        {content}
      </Modal>
    );
    // The native modal never says that it is on screen: the entrance
    // begins by itself, in JavaScript.
    await advance(160);
    await answerProbe();
    await advance(SETTLE);
    expect(play).not.toHaveBeenCalled();
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('lets native code play the entrance and the exit', async () => {
    const { driver, play, ends, elapsed } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount(props);
    jest.clearAllMocks();

    await modal.open();
    expect(calls).toEqual(['willShow']);
    expect(play).toHaveBeenCalledTimes(1);
    const [viewTag, entrance] = play.mock.calls[0]!;
    expect(viewTag).toBe(VIEW_TAG);
    expect(entrance).toMatchObject({
      from: 0,
      to: 1,
      duration: 300,
      backdropDuration: 300,
      // Native code waits for the modal to be on screen by itself.
      wait: 150,
    });
    // The easing, as React Native samples it: 18 frames and the end.
    expect(entrance.frames).toHaveLength(19);
    expect(entrance.frames[0]).toBe(0);
    expect(entrance.frames[18]).toBe(1);
    // JavaScript starts no animation of its own.
    expect(native.startAnimatingNode).not.toHaveBeenCalled();

    // Nothing settles before native code says so.
    await advance(SETTLE);
    expect(calls).toEqual(['willShow']);
    await act(async () => ends[0]!('finished'));
    expect(calls).toEqual(['willShow', 'show']);

    // The entrance began long ago.
    elapsed.mockReturnValue(5000);
    await modal.close();
    expect(calls).toEqual(['willShow', 'show', 'willHide']);
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1]![1]).toMatchObject({
      from: 1,
      to: 0,
      duration: 300,
      wait: null,
    });
    expect(screen.getByText('content')).toBeTruthy();
    await act(async () => ends[1]!('finished'));
    expect(calls).toEqual(['willShow', 'show', 'willHide', 'hide']);
    expect(screen.queryByText('content')).toBeNull();
  });

  it('plays the whole entrance when the modal is shown again', async () => {
    const { driver, play, ends, elapsed } = fakeDriver();
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    await act(async () => ends[0]!('finished'));
    elapsed.mockReturnValue(5000);
    await modal.close();
    await act(async () => ends[1]!('finished'));

    // Native code has forgotten the content that was removed: it knows no
    // time for the new one.
    elapsed.mockReturnValue(0);
    await modal.open();
    expect(play).toHaveBeenCalledTimes(3);
    expect(play.mock.calls[2]![1]).toMatchObject({
      from: 0,
      to: 1,
      duration: 300,
      backdropDuration: 300,
    });
  });

  it('uses its own clock when native code has forgotten the content', async () => {
    const { driver, play, elapsed } = fakeDriver();
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    await advance(100);
    // Native code knows nothing about the view.
    elapsed.mockReturnValue(null);
    await modal.close();
    const reversal = play.mock.calls[1]![1];
    expect(reversal.to).toBe(0);
    // A third of the entrance has played, by the clock of JavaScript.
    expect(reversal.duration).toBeGreaterThan(80);
    expect(reversal.duration).toBeLessThan(140);
  });

  it('does not wait for a modal that renders in place', async () => {
    const { driver, play } = fakeDriver();
    setNativeDriver(driver);
    const modal = await mount({ coverScreen: false });
    await modal.open();
    expect(play.mock.calls[0]![1]).toMatchObject({ to: 1, wait: null });
  });

  it('shortens a reversal by the time native code reports', async () => {
    const { driver, play, elapsed, stop } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount(props);
    await modal.open();

    // A third of the entrance has played.
    elapsed.mockReturnValue(100);
    await modal.close();
    expect(stop).toHaveBeenCalledWith(VIEW_TAG, false);
    expect(play).toHaveBeenCalledTimes(2);
    const reversal = play.mock.calls[1]![1];
    expect(reversal.to).toBe(0);
    expect(reversal.duration).toBeCloseTo(100);
    // The entrance was interrupted: only the hiding is announced.
    expect(calls).toEqual(['willShow', 'willHide']);
  });

  it('animates in JavaScript when native code moved nothing', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { driver, play, ends } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount(props);
    await modal.open();
    await act(async () => ends[0]!('undelivered'));
    expect(warn).toHaveBeenCalledTimes(1);
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);

    // And from then on.
    await modal.close();
    await advance(SETTLE);
    expect(play).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['willShow', 'show', 'willHide', 'hide']);
    warn.mockRestore();
  });

  it('plays the whole entrance in JavaScript after native code moved nothing', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { driver, ends } = fakeDriver();
    setNativeDriver(driver);
    const modal = await mount();
    jest.clearAllMocks();
    await modal.open();
    // Native code tried for a while before it gave up. Nothing moved in
    // that time: it is no part of the entrance.
    await advance(200);
    await act(async () => ends[0]!('undelivered'));
    // The content and the backdrop, 300 ms each: 18 frames and the end.
    expect(
      native.startAnimatingNode!.mock.calls.map(
        ([, , config]) => (config.frames as number[]).length
      )
    ).toEqual([19, 19]);
    warn.mockRestore();
  });

  it('follows the content when React replaces its view', async () => {
    mockTags.distinct = true;
    const { driver, play, stop, ends, calls } = fakeDriver();
    setNativeDriver(driver);
    const tree = (isVisible: boolean, avoidKeyboard: boolean) => (
      <Modal
        isVisible={isVisible}
        avoidKeyboard={avoidKeyboard}
        swipeDirection="down"
      >
        {content}
      </Modal>
    );
    await render(tree(false, false));
    await answerProbe();
    await screen.rerender(tree(true, false));
    const first = play.mock.calls[0]![0];
    await act(async () => ends[0]!('finished'));
    expect(calls).toContain(`watch ${first}`);

    // The view that avoids the keyboard goes around the content: React
    // makes a new view for the content.
    await screen.rerender(tree(true, true));
    expect(stop).toHaveBeenCalledWith(first, true);
    expect(calls).toContain(`unwatch ${first}`);

    await screen.rerender(tree(false, true));
    expect(play).toHaveBeenCalledTimes(2);
    const second = play.mock.calls[1]![0];
    expect(second).not.toBe(first);
    expect(calls).toContain(`watch ${second}`);
    expect(play.mock.calls[1]![1]).toMatchObject({ from: 1, to: 0 });
  });

  it('goes on with the entrance on the view that replaces the content', async () => {
    mockTags.distinct = true;
    const { driver, play, stop } = fakeDriver();
    setNativeDriver(driver);
    const tree = (isVisible: boolean, avoidKeyboard: boolean) => (
      <Modal isVisible={isVisible} avoidKeyboard={avoidKeyboard}>
        {content}
      </Modal>
    );
    await render(tree(false, false));
    await answerProbe();
    await screen.rerender(tree(true, false));
    expect(play).toHaveBeenCalledTimes(1);
    const first = play.mock.calls[0]![0];

    // In the middle of the entrance.
    await screen.rerender(tree(true, true));
    expect(stop).toHaveBeenCalledWith(first, true);
    expect(play).toHaveBeenCalledTimes(2);
    const [second, entrance] = play.mock.calls[1]!;
    expect(second).not.toBe(first);
    expect(entrance).toMatchObject({ to: 1 });
  });

  it('settles by itself when native code never answers', async () => {
    const { driver, stop } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount(props);
    await modal.open();
    await advance(300 + 150 + 999);
    expect(calls).toEqual(['willShow']);
    await advance(2);
    expect(calls).toEqual(['willShow', 'show']);
    expect(stop).toHaveBeenCalledWith(VIEW_TAG, false);
  });

  it('ignores an answer that comes after the modal moved on', async () => {
    const { driver, ends } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount(props);
    await modal.open();
    await modal.close();
    // The entrance was replaced by the exit.
    await act(async () => ends[0]!('replaced'));
    await act(async () => ends[0]!('finished'));
    expect(calls).toEqual(['willShow', 'willHide']);
    await act(async () => ends[1]!('finished'));
    expect(calls).toEqual(['willShow', 'willHide', 'hide']);
  });

  it('animates in JavaScript when the backdrop is on the JS driver', async () => {
    const { driver, play } = fakeDriver();
    setNativeDriver(driver);
    const { calls, props } = lifecycle();
    const modal = await mount({ ...props, useNativeDriverForBackdrop: false });
    await modal.open();
    await advance(SETTLE);
    expect(play).not.toHaveBeenCalled();
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('forgets the modal when its content is removed', async () => {
    const { driver, stop } = fakeDriver();
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    await screen.unmount();
    expect(stop).toHaveBeenCalledWith(VIEW_TAG, true);
  });
});

describe('native animation engine', () => {
  const SIZE = { width: WIDTH, height: HEIGHT };
  const programOf = (
    name: Parameters<typeof resolveAnimation>[0],
    kind: 'in' | 'out',
    transform: unknown = undefined,
    opacity: unknown = undefined
  ) =>
    encodeProgram(
      toProgram(resolveAnimation(name, kind, SIZE), kind, transform, opacity)!
    );

  /** Mounts a hidden modal, and lets it see that native code works. */
  const mount = async (props: Partial<ModalProps> = {}) => {
    const tree = (isVisible: boolean, more: Partial<ModalProps> = {}) => (
      <Modal isVisible={isVisible} swipeDirection="down" {...props} {...more}>
        {content}
      </Modal>
    );
    await render(tree(false));
    await answerProbe();
    return {
      open: (more?: Partial<ModalProps>) => screen.rerender(tree(true, more)),
      close: (more?: Partial<ModalProps>) => screen.rerender(tree(false, more)),
    };
  };

  const styleOf = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as object) as {
      opacity?: number;
      transform?: { [property: string]: unknown }[];
    };

  /** The view around the content. */
  const layerOf = () => contentOf().parent!;

  it('lets native code place the content', async () => {
    const { driver, play, ends, pose, elapsed } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount();
    jest.clearAllMocks();

    await modal.open();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]![1]).toMatchObject({
      from: 0,
      to: 1,
      program: programOf('slideInUp', 'in'),
    });
    // The content is rendered where the entrance starts, with plain numbers:
    // nothing of Animated is on it.
    expect(styleOf(contentOf())).toMatchObject({
      opacity: 1,
      transform: [{ translateY: HEIGHT }],
    });
    // The view around it carries the swipe.
    expect(styleOf(layerOf()).transform).toEqual([
      { translateX: 0 },
      { translateY: 0 },
    ]);
    expect(native.startAnimatingNode).not.toHaveBeenCalled();

    await act(async () => ends[0]!('finished'));
    expect(styleOf(contentOf()).transform).toEqual([{ translateY: 0 }]);
    // Native code is told where the content rests.
    expect(pose).toHaveBeenLastCalledWith(
      VIEW_TAG,
      programOf('slideInUp', 'in'),
      1
    );

    elapsed.mockReturnValue(5000);
    await modal.close();
    expect(play.mock.calls[1]![1]).toMatchObject({
      from: 1,
      to: 0,
      program: programOf('slideOutDown', 'out'),
    });
    await act(async () => ends[1]!('finished'));
    expect(screen.queryByText('content')).toBeNull();
  });

  it('keeps the content where it is rendered when the entrance is reversed', async () => {
    const { driver, play } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    const entering = styleOf(contentOf());
    expect(entering.transform).toEqual([{ translateY: HEIGHT }]);

    // The owner hides the modal before the entrance ends. Native code plays
    // the entrance backwards from where the content is: a new style from
    // React would put the content at rest for a frame.
    await modal.close();
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1]![1]).toMatchObject({ to: 0 });
    expect(styleOf(contentOf())).toEqual(entering);

    // And shown again before it is gone.
    await modal.open();
    expect(styleOf(contentOf())).toEqual(entering);
  });

  it('sends the opacity and the transform of the owner with the animation', async () => {
    const { driver, play, ends, pose } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const style = { opacity: 0.5, transform: [{ rotate: '90deg' }] };
    const modal = await mount({ style });
    await modal.open();
    expect(play.mock.calls[0]![1].program).toEqual(
      programOf('slideInUp', 'in', style.transform, 0.5)
    );
    await act(async () => ends[0]!('finished'));

    // The owner changes its style while the modal is shown.
    pose.mockClear();
    const turned = { opacity: 0.5, transform: [{ rotate: '180deg' }] };
    await modal.open({ style: turned });
    expect(pose).toHaveBeenCalledTimes(1);
    expect(pose).toHaveBeenCalledWith(
      VIEW_TAG,
      programOf('slideInUp', 'in', turned.transform, 0.5),
      1
    );
    // An equal style is not sent again.
    await modal.open({ style: { ...turned } });
    expect(pose).toHaveBeenCalledTimes(1);
  });

  it('gives a play that is running the new program of the owner', async () => {
    const { driver, play, stop, pose, ends } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const style = { transform: [{ rotate: '0deg' }] };
    const modal = await mount({ style });
    await modal.open();
    expect(play).toHaveBeenCalledTimes(1);
    expect(pose).not.toHaveBeenCalled();

    // The owner turns the content while it comes in.
    const turned = { transform: [{ rotate: '90deg' }] };
    await modal.open({ style: turned });
    // The entrance goes on: it is not stopped and played again.
    expect(play).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    // It ends at 1, which is where the content is if it has just ended.
    expect(pose).toHaveBeenCalledTimes(1);
    expect(pose).toHaveBeenCalledWith(
      VIEW_TAG,
      programOf('slideInUp', 'in', turned.transform),
      1
    );
    // An equal style is not sent again.
    await modal.open({ style: { transform: [{ rotate: '90deg' }] } });
    expect(pose).toHaveBeenCalledTimes(1);

    // The exit gets its program with its own play.
    await act(async () => ends[0]!('finished'));
    pose.mockClear();
    await modal.close({ style: turned });
    expect(play.mock.calls[1]![1].program).toEqual(
      programOf('slideOutDown', 'out', turned.transform)
    );
    expect(pose).not.toHaveBeenCalled();
    // A new style during the exit goes to that play, which ends at 0.
    const back = { transform: [{ rotate: '45deg' }] };
    await modal.close({ style: back });
    expect(play).toHaveBeenCalledTimes(2);
    expect(pose).toHaveBeenCalledTimes(1);
    expect(pose).toHaveBeenCalledWith(
      VIEW_TAG,
      programOf('slideOutDown', 'out', back.transform),
      0
    );
  });

  it('gives the new program to the play that takes the content back', async () => {
    const { driver, play, pose } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount({ style: { transform: [{ rotate: '0deg' }] } });
    await modal.open();
    // The owner hides the modal before the entrance ends, and turns the
    // content at the same time.
    const turned = { transform: [{ rotate: '90deg' }] };
    await modal.close({ style: turned });
    // The entrance was still running when the style changed.
    expect(pose).toHaveBeenCalledTimes(1);
    expect(pose).toHaveBeenCalledWith(
      VIEW_TAG,
      programOf('slideInUp', 'in', turned.transform),
      1
    );
    // The play that replaces it runs the entrance backwards, turned too.
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1]![1]).toMatchObject({
      to: 0,
      program: programOf('slideInUp', 'in', turned.transform),
    });
  });

  it('keeps the swipe on the view around the content', async () => {
    const { driver, ends } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    await act(async () => ends[0]!('finished'));

    const finger = touch({ x: 100, y: 200 });
    await finger.down();
    await finger.move({ x: 100, y: 260 });
    // The offset goes to an animated value, as it does without the engine.
    expect(
      native.setAnimatedNodeValue!.mock.calls.some(([, value]) => value === 60)
    ).toBe(true);
    // That value moves the view around the content, and not the content.
    expect(
      styleOf(layerOf()).transform!.map((entry) => Object.keys(entry)[0])
    ).toEqual(['translateX', 'translateY']);
    expect(styleOf(contentOf()).transform).toEqual([{ translateY: 0 }]);
    await finger.up();
  });

  it('leaves to Animated an animation that native code cannot play', async () => {
    const { driver, play, ends } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount({
      animationIn: {
        from: { backgroundColor: 'red', opacity: 0 },
        to: { backgroundColor: 'blue', opacity: 1 },
      },
    });
    await modal.open();
    // Native code still keeps the time.
    expect(play.mock.calls[0]![1]).toMatchObject({ to: 1, program: null });
    await act(async () => ends[0]!('finished'));
    // The exit is one that it can play.
    await modal.close();
    expect(play.mock.calls[1]![1].program).toEqual(
      programOf('slideOutDown', 'out')
    );
  });

  it('gives the content back to Animated when native code could not place it', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { driver, play, ends } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const { calls, props } = (() => {
      const seen: string[] = [];
      return {
        calls: seen,
        props: {
          onModalWillShow: () => seen.push('willShow'),
          onModalShow: () => seen.push('show'),
        } as Partial<ModalProps>,
      };
    })();
    const modal = await mount(props);
    await modal.open();
    expect(play.mock.calls[0]![1].program).not.toBeNull();

    await act(async () => ends[0]!('unwritten'));
    expect(warn).toHaveBeenCalledTimes(1);
    // The same entrance, now through the animated values.
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1]![1]).toMatchObject({ to: 1, program: null });
    expect(calls).toEqual(['willShow']);
    await act(async () => ends[1]!('finished'));
    expect(calls).toEqual(['willShow', 'show']);

    // And so for the modals shown afterwards.
    await modal.close();
    await act(async () => ends[2]!('finished'));
    await modal.open();
    expect(play.mock.calls[3]![1].program).toBeNull();
    warn.mockRestore();
  });

  it('adds a view to carry the swipe in a modal that avoids the keyboard', async () => {
    const { driver, play } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount({ avoidKeyboard: true });
    await modal.open();
    expect(play.mock.calls[0]![1].program).toEqual(
      programOf('slideInUp', 'in')
    );
    expect(
      styleOf(layerOf()).transform!.map((entry) => Object.keys(entry)[0])
    ).toEqual(['translateX', 'translateY']);
  });

  it('gives the backdrop to native code with the content', async () => {
    mockTags.distinct = true;
    const { driver, play } = fakeDriver({ poses: true });
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    // The view of the backdrop, which is not the view of the content.
    const [contentTag, entrance] = play.mock.calls[0]!;
    expect(typeof entrance.backdropTag).toBe('number');
    expect(entrance.backdropTag).not.toBe(contentTag);

    const other = fakeDriver({ poses: true });
    setNativeDriver(other.driver);
    await screen.unmount();
    const plain = await mount({ hasBackdrop: false });
    await plain.open();
    expect(other.play.mock.calls[0]![1].backdropTag).toBeNull();
  });

  it('does not place the content on a version it was not tested on', async () => {
    const { driver, play } = fakeDriver({ poses: false });
    setNativeDriver(driver);
    const modal = await mount();
    await modal.open();
    expect(play.mock.calls[0]![1].program).toBeNull();
  });
});
