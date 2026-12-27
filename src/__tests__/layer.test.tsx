import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Activity } from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { BackHandler, NativeModules, Platform, Text } from 'react-native';

import Modal, { setNativeEngine } from '../index';
import type { ModalProps } from '../index';
import { getNativeDriver, hasLayer, setNativeDriver } from '../native';
import type { NativeDriver } from '../native';

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

const SETTLE = 1000;

const content = <Text>content</Text>;

/** A driver of an app that has, or has not, the native view of the layer. */
const driverWith = (layer: boolean): NativeDriver => ({
  poses: false,
  layer,
  pose: jest.fn<NativeDriver['pose']>(),
  progressEvent: 'onFakeProgress',
  swipeEvent: 'onFakeSwipe',
  play: jest.fn<NativeDriver['play']>(),
  stop: jest.fn<NativeDriver['stop']>(),
  elapsed: jest.fn<NativeDriver['elapsed']>(() => 0),
  probe: jest.fn<NativeDriver['probe']>(),
  watch: jest.fn<NativeDriver['watch']>(),
  unwatch: jest.fn<NativeDriver['unwatch']>(),
  begin: jest.fn<NativeDriver['begin']>(() => false),
  end: jest.fn<NativeDriver['end']>(() => null),
});

type Handler = (event: {
  nativeEvent: { width: number; height: number };
}) => void;

type Rendered = {
  type: string;
  props: { [name: string]: unknown };
  children: (Rendered | string)[] | null;
};

/** The first native view of a kind that the modal rendered, if any. */
const find = (type: string): Rendered | null => {
  const search = (node: Rendered | string | null): Rendered | null => {
    if (node === null || typeof node === 'string') {
      return null;
    }
    if (node.type === type) {
      return node;
    }
    for (const child of node.children ?? []) {
      const found = search(child);
      if (found) {
        return found;
      }
    }
    return null;
  };
  const tree = screen.toJSON() as Rendered | Rendered[] | null;
  for (const root of Array.isArray(tree) ? tree : [tree]) {
    const found = search(root);
    if (found) {
      return found;
    }
  }
  return null;
};

/** The native view of the layer, if the modal rendered one. */
const layerView = () => find('SbaiahmedModalLayer');

const nativeModal = () => find('Modal');

/** What native code says once the layer is on screen. */
const size = async (width: number, height: number) => {
  await act(async () => {
    (layerView()!.props.onSize as Handler)({ nativeEvent: { width, height } });
  });
};

const lifecycle = () => {
  const calls: string[] = [];
  const props: Partial<ModalProps> = {
    onModalWillShow: () => calls.push('willShow'),
    onModalShow: () => calls.push('show'),
    onModalWillHide: () => calls.push('willHide'),
    onModalHide: () => calls.push('hide'),
    onShow: () => {
      calls.push('onShow');
    },
    onDismiss: () => calls.push('onDismiss'),
  };
  return { calls, props };
};

const realRequestAnimationFrame = global.requestAnimationFrame;

beforeEach(() => {
  jest.useFakeTimers();
  // Animated asks for one frame at a time. The fake timers then give each
  // frame its 16 ms, as the other tests of the modal do.
  global.requestAnimationFrame = (callback) =>
    setTimeout(() => callback(Date.now()), 16) as unknown as number;
  jest.clearAllMocks();
});

afterEach(() => {
  setNativeDriver(null);
  setNativeEngine(true);
  // Also what a test that failed did not put back.
  jest.restoreAllMocks();
  global.requestAnimationFrame = realRequestAnimationFrame;
  jest.useRealTimers();
});

describe('stackable', () => {
  it('shows the modal in a layer of the library, not in a native modal', async () => {
    setNativeDriver(driverWith(true));
    await render(
      <Modal isVisible stackable useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).not.toBeNull();
    expect(nativeModal()).toBeNull();
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('keeps the native modal in an app without the native view', async () => {
    setNativeDriver(driverWith(false));
    await render(
      <Modal isVisible stackable useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).toBeNull();
    expect(nativeModal()).not.toBeNull();
  });

  it('keeps the native modal without native code, and when it is turned off', async () => {
    const view = await render(
      <Modal isVisible stackable useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).toBeNull();
    expect(nativeModal()).not.toBeNull();
    await view.unmount();

    setNativeDriver(driverWith(true));
    setNativeEngine(false);
    await render(
      <Modal isVisible stackable useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).toBeNull();
    expect(nativeModal()).not.toBeNull();
  });

  it('changes nothing without the prop, and in place', async () => {
    setNativeDriver(driverWith(true));
    const view = await render(
      <Modal isVisible useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).toBeNull();
    expect(nativeModal()).not.toBeNull();
    await view.unmount();

    await render(
      <Modal isVisible stackable coverScreen={false} useNativeDriver={false}>
        {content}
      </Modal>
    );
    expect(layerView()).toBeNull();
    expect(nativeModal()).toBeNull();
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('starts when the layer is on screen, and tells the owner once', async () => {
    setNativeDriver(driverWith(true));
    const { calls, props } = lifecycle();
    await render(
      <Modal
        isVisible
        stackable
        useNativeDriver={false}
        testID="modal"
        {...props}
      >
        {content}
      </Modal>
    );
    expect(calls).toEqual(['willShow']);

    await size(400, 800);
    expect(calls).toEqual(['willShow', 'onShow']);
    // The content covers the area that native code gave.
    expect(screen.getByTestId('modal').props.style).toEqual(
      expect.arrayContaining([{ width: 400, height: 800 }])
    );

    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'onShow', 'show']);

    // The area changes, when the device turns for one. It is no new opening.
    await size(800, 400);
    expect(calls).toEqual(['willShow', 'onShow', 'show']);
    expect(screen.getByTestId('modal').props.style).toEqual(
      expect.arrayContaining([{ width: 800, height: 400 }])
    );
  });

  it('opens anyway when native code does not answer', async () => {
    setNativeDriver(driverWith(true));
    const { calls, props } = lifecycle();
    await render(
      <Modal isVisible stackable useNativeDriver={false} {...props}>
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('renders nothing while hidden, and says when it is gone', async () => {
    setNativeDriver(driverWith(true));
    const { calls, props } = lifecycle();
    const tree = (isVisible: boolean) => (
      <Modal isVisible={isVisible} stackable useNativeDriver={false} {...props}>
        {content}
      </Modal>
    );
    const view = await render(tree(true));
    await size(400, 800);
    await advance(SETTLE);

    await view.rerender(tree(false));
    await advance(SETTLE);
    expect(layerView()).toBeNull();
    expect(nativeModal()).toBeNull();
    expect(screen.queryByText('content')).toBeNull();
    // React Native calls `onDismiss` on iOS only: so does the layer.
    expect(calls).toEqual(
      Platform.OS === 'ios'
        ? ['willShow', 'onShow', 'show', 'willHide', 'hide', 'onDismiss']
        : ['willShow', 'onShow', 'show', 'willHide', 'hide']
    );

    // And it opens again.
    await view.rerender(tree(true));
    expect(layerView()).not.toBeNull();
    await size(400, 800);
    expect(calls.slice(-2)).toEqual(['willShow', 'onShow']);
  });

  it('listens to the back button, which no native modal reports for it', async () => {
    setNativeDriver(driverWith(true));
    const listen = jest.spyOn(BackHandler, 'addEventListener');
    const onBackButtonPress = jest.fn();
    await render(
      <Modal
        isVisible
        stackable
        useNativeDriver={false}
        onBackButtonPress={onBackButtonPress}
      >
        {content}
      </Modal>
    );
    // Not before the layer is on screen: a modal that is declared in a
    // screen that is not shown would take the press and show nothing.
    expect(listen).not.toHaveBeenCalled();
    await size(400, 800);
    expect(listen).toHaveBeenCalledTimes(1);
    const [name, pressBack] = listen.mock.calls[0]!;
    expect(name).toBe('hardwareBackPress');
    // The modal takes the press: the app does not go back.
    expect((pressBack as () => unknown)()).toBe(true);
    expect(onBackButtonPress).toHaveBeenCalledTimes(1);
    listen.mockRestore();
  });

  it('opens in a native modal on Android while a modal without the prop is shown', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const tree = (first: boolean, second: boolean) => (
      <>
        <Modal isVisible={first} useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible={second} stackable useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    // A layer is in the window of the app, under the window of the first
    // modal: the second would not be seen.
    const view = await render(tree(true, false));
    await advance(SETTLE);
    await view.rerender(tree(true, true));
    await advance(SETTLE);
    expect(screen.getByText('second')).toBeTruthy();
    expect(layerView()).toBeNull();

    // With nothing over the app, it is a layer again.
    await view.rerender(tree(false, false));
    await advance(SETTLE);
    await view.rerender(tree(false, true));
    expect(layerView()).not.toBeNull();
    expect(screen.getByText('second')).toBeTruthy();
    platform.restore();
  });

  it('opens in a native modal on Android when a modal before it opens with it', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const tree = (shown: boolean) => (
      <>
        <Modal isVisible={shown} useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible={shown} stackable useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    // Both are shown from the start. The second one comes last, so it has
    // to be over the first: a layer would be under the window of the first.
    const view = await render(tree(true));
    await advance(SETTLE);
    expect(layerView()).toBeNull();
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.getByText('second')).toBeTruthy();

    // And when both open in one update later.
    await view.rerender(tree(false));
    await advance(SETTLE);
    expect(screen.queryByText('second')).toBeNull();
    await view.rerender(tree(true));
    await advance(SETTLE);
    expect(layerView()).toBeNull();
    expect(screen.getByText('second')).toBeTruthy();

    // Alone, it is a layer again.
    await view.rerender(tree(false));
    await advance(SETTLE);
    await view.rerender(
      <>
        <Modal isVisible={false} useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible stackable useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    expect(layerView()).not.toBeNull();
    platform.restore();
  });

  it('stays in a layer on Android under a modal that opens with it, after it', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    // The modal without the prop comes last: its window is over the layer,
    // which is the order of the two.
    await render(
      <>
        <Modal isVisible stackable useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    await advance(SETTLE);
    expect(layerView()).not.toBeNull();
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.getByText('second')).toBeTruthy();
    platform.restore();
  });

  it('stays in a layer on Android under a modal that is declared inside it', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    // Both open in one update. The window of the modal inside is over the
    // layer, which is where that modal belongs.
    await render(
      <Modal isVisible stackable useNativeDriver={false}>
        <Text>outside</Text>
        <Modal isVisible useNativeDriver={false}>
          <Text>inside</Text>
        </Modal>
      </Modal>
    );
    await advance(SETTLE);
    expect(layerView()).not.toBeNull();
    expect(screen.getByText('outside')).toBeTruthy();
    expect(screen.getByText('inside')).toBeTruthy();
    platform.restore();
  });

  it('stays in its layer on Android when React shows its screen again', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const tree = (mode: 'visible' | 'hidden', regular: boolean) => (
      <>
        <Modal isVisible={regular} useNativeDriver={false}>
          <Text>regular</Text>
        </Modal>
        <Activity mode={mode}>
          <Modal isVisible stackable useNativeDriver={false}>
            <Text>layered</Text>
          </Modal>
        </Activity>
      </>
    );
    const view = await render(tree('visible', false));
    await size(400, 800);
    await advance(SETTLE);
    // A modal without the prop opens later, over the layer.
    await view.rerender(tree('visible', true));
    await advance(SETTLE);
    expect(layerView()).not.toBeNull();

    // A navigator that freezes a screen hides it and shows it again. React
    // then runs the layout effects of the screen again: the modal is on
    // screen already, and must not start over in a native modal window.
    await view.rerender(tree('hidden', true));
    await view.rerender(tree('visible', true));
    expect(layerView()).not.toBeNull();
    platform.restore();
  });

  it('gives the back button to the stackable modal on top', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    // React Native asks the listener that came last first, and stops at the
    // first one that takes the press.
    type Listener = Parameters<typeof BackHandler.addEventListener>[1];
    const listeners: Listener[] = [];
    const listen = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_name, listener) => {
        listeners.push(listener);
        return {
          remove: () => {
            listeners.splice(listeners.indexOf(listener), 1);
          },
        };
      });
    const pressBack = () =>
      [...listeners]
        .reverse()
        .some((listener) => (listener as () => unknown)() === true);
    const closed: string[] = [];
    await render(
      <>
        <Modal
          isVisible
          stackable
          useNativeDriver={false}
          testID="first"
          onBackButtonPress={() => closed.push('first')}
        >
          <Text>first</Text>
        </Modal>
        <Modal
          isVisible
          stackable
          useNativeDriver={false}
          testID="second"
          onBackButtonPress={() => closed.push('second')}
        >
          <Text>second</Text>
        </Modal>
      </>
    );
    const sizeOf = async (testID: string, width: number, height: number) => {
      const layers: Rendered[] = [];
      const collect = (node: Rendered | string | null) => {
        if (node === null || typeof node === 'string') {
          return;
        }
        if (node.type === 'SbaiahmedModalLayer') {
          layers.push(node);
        }
        (node.children ?? []).forEach(collect);
      };
      const tree = screen.toJSON() as Rendered | Rendered[] | null;
      (Array.isArray(tree) ? tree : [tree]).forEach(collect);
      const layer = layers.find((node) =>
        JSON.stringify(node).includes(`"testID":"${testID}"`)
      )!;
      await act(async () => {
        (layer.props.onSize as Handler)({ nativeEvent: { width, height } });
      });
    };
    // The second one in the tree is on screen first: the first one opened
    // last, and is on top.
    await sizeOf('second', 400, 800);
    await sizeOf('first', 400, 800);
    expect(pressBack()).toBe(true);
    expect(closed).toEqual(['first']);

    // A navigator takes their screen away and brings it back: the layers
    // say so in the order of the tree. The one on top is still the same.
    await sizeOf('first', 0, 0);
    await sizeOf('second', 0, 0);
    expect(pressBack()).toBe(false);
    await sizeOf('first', 400, 800);
    await sizeOf('second', 400, 800);
    expect(pressBack()).toBe(true);
    expect(closed).toEqual(['first', 'first']);
    listen.mockRestore();
    platform.restore();
  });

  it('takes the back button on top even with nothing to do with it', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    type Listener = Parameters<typeof BackHandler.addEventListener>[1];
    const listeners: Listener[] = [];
    const listen = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_name, listener) => {
        listeners.push(listener);
        return {
          remove: () => {
            listeners.splice(listeners.indexOf(listener), 1);
          },
        };
      });
    const pressBack = () =>
      [...listeners]
        .reverse()
        .some((listener) => (listener as () => unknown)() === true);
    const under = jest.fn();
    const tree = (top: boolean) => (
      <>
        <Modal
          isVisible
          stackable
          useNativeDriver={false}
          onBackButtonPress={under}
        >
          <Text>under</Text>
        </Modal>
        <Modal isVisible={top} stackable useNativeDriver={false}>
          <Text>top</Text>
        </Modal>
      </>
    );
    const view = await render(tree(false));
    await size(400, 800);
    await view.rerender(tree(true));
    const layers = () => {
      const found: Rendered[] = [];
      const collect = (node: Rendered | string | null) => {
        if (node === null || typeof node === 'string') {
          return;
        }
        if (node.type === 'SbaiahmedModalLayer') {
          found.push(node);
        }
        (node.children ?? []).forEach(collect);
      };
      const json = screen.toJSON() as Rendered | Rendered[] | null;
      (Array.isArray(json) ? json : [json]).forEach(collect);
      return found;
    };
    await act(async () => {
      (layers()[1]!.props.onSize as Handler)({
        nativeEvent: { width: 400, height: 800 },
      });
    });

    // The window of a native modal takes the press whatever the modal does
    // with it. So does the layer on top: the press is not for the modal
    // under it, nor for the app.
    expect(pressBack()).toBe(true);
    expect(under).not.toHaveBeenCalled();

    // Once the modal on top is gone, the press is for the other one.
    await view.rerender(tree(false));
    await advance(SETTLE);
    expect(pressBack()).toBe(true);
    expect(under).toHaveBeenCalledTimes(1);
    listen.mockRestore();
    platform.restore();
  });

  it('lets a modal that is in place inside it answer the back button', async () => {
    setNativeDriver(driverWith(true));
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    type Listener = Parameters<typeof BackHandler.addEventListener>[1];
    const listeners: Listener[] = [];
    const listen = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_name, listener) => {
        listeners.push(listener);
        return {
          remove: () => {
            listeners.splice(listeners.indexOf(listener), 1);
          },
        };
      });
    const pressBack = () =>
      [...listeners]
        .reverse()
        .some((listener) => (listener as () => unknown)() === true);
    const inside = jest.fn();
    const tree = (inner: boolean) => (
      <Modal isVisible stackable useNativeDriver={false}>
        <Text>outside</Text>
        <Modal
          isVisible={inner}
          coverScreen={false}
          useNativeDriver={false}
          onBackButtonPress={inside}
        >
          <Text>inside</Text>
        </Modal>
      </Modal>
    );
    // Both open in one update. The layer listens last, once it is on
    // screen, so React Native asks it first: it passes the press on to the
    // modal that is shown inside it.
    const view = await render(tree(true));
    await size(400, 800);
    expect(pressBack()).toBe(true);
    expect(inside).toHaveBeenCalledTimes(1);

    // Without it, the layer takes the press itself.
    await view.rerender(tree(false));
    await advance(SETTLE);
    expect(pressBack()).toBe(true);
    expect(inside).toHaveBeenCalledTimes(1);
    listen.mockRestore();
    platform.restore();
  });

  it('opens in a layer on iOS beside a modal without the prop', async () => {
    setNativeDriver(driverWith(true));
    const view = await render(
      <>
        <Modal isVisible useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible={false} stackable useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    await advance(SETTLE);
    await view.rerender(
      <>
        <Modal isVisible useNativeDriver={false}>
          <Text>first</Text>
        </Modal>
        <Modal isVisible stackable useNativeDriver={false}>
          <Text>second</Text>
        </Modal>
      </>
    );
    expect(layerView()).not.toBeNull();
    expect(screen.getByText('second')).toBeTruthy();
  });

  it('needs a version of React Native that the native code is tested on', () => {
    const modules = NativeModules as { SbaiahmedModal?: unknown };
    const constants = Platform.constants;
    const version = jest.spyOn(Platform, 'constants', 'get');
    // What the app has: its native module, and its version of React Native.
    const withApp = (native: unknown, minor: number) => {
      modules.SbaiahmedModal = native;
      version.mockReturnValue({
        ...constants,
        reactNativeVersion: {
          ...constants.reactNativeVersion,
          major: 0,
          minor,
        },
      } as typeof constants);
      setNativeDriver(undefined);
      return hasLayer();
    };
    const native = { hasLayer: () => true };
    // From 0.82, the first version in which every app is on the New
    // Architecture, to 0.88. Native code also places the content itself
    // there, and only there.
    for (const minor of [82, 85, 88]) {
      expect(withApp(native, minor)).toBe(true);
      expect(getNativeDriver()?.poses).toBe(true);
    }
    for (const minor of [81, 89]) {
      expect(withApp(native, minor)).toBe(false);
      expect(getNativeDriver()?.poses).toBe(false);
    }
    // An app built before the library had the view.
    expect(withApp({}, 88)).toBe(false);
    expect(withApp(undefined, 88)).toBe(false);

    setNativeEngine(false);
    expect(withApp(native, 88)).toBe(false);

    delete modules.SbaiahmedModal;
    version.mockRestore();
  });

  it('leaves the back button alone while its layer is off the screen', async () => {
    setNativeDriver(driverWith(true));
    const remove = jest.fn();
    const listen = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockReturnValue({ remove });
    await render(
      <Modal
        isVisible
        stackable
        useNativeDriver={false}
        onBackButtonPress={() => {}}
      >
        {content}
      </Modal>
    );
    await size(400, 800);
    expect(listen).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();

    // A navigator takes the screen of the modal away, and the layer goes
    // with it: native code says 0 by 0. The press is for what is shown.
    await size(0, 0);
    expect(remove).toHaveBeenCalledTimes(1);
    // The content keeps its size for when the layer is back.
    expect(JSON.stringify(screen.toJSON())).toContain('"width":400');

    await size(400, 800);
    expect(listen).toHaveBeenCalledTimes(2);
    listen.mockRestore();
  });

  it('says that it is gone on iOS when the prop was taken away while it was shown', async () => {
    setNativeDriver(driverWith(true));
    const { calls, props } = lifecycle();
    const tree = (isVisible: boolean, stackable: boolean) => (
      <Modal
        isVisible={isVisible}
        stackable={stackable}
        useNativeDriver={false}
        {...props}
      >
        {content}
      </Modal>
    );
    const view = await render(tree(true, true));
    await size(400, 800);
    await advance(SETTLE);

    // It stays in its layer until it is hidden, and it is the layer that
    // says that it is gone: no native modal was shown to say so.
    await view.rerender(tree(true, false));
    await view.rerender(tree(false, false));
    await advance(SETTLE);
    expect(calls).toEqual([
      'willShow',
      'onShow',
      'show',
      'willHide',
      'hide',
      'onDismiss',
    ]);
  });

  it('only changes the way it is shown while it is hidden', async () => {
    setNativeDriver(driverWith(true));
    const tree = (isVisible: boolean, stackable: boolean) => (
      <Modal
        isVisible={isVisible}
        stackable={stackable}
        useNativeDriver={false}
      >
        {content}
      </Modal>
    );
    const view = await render(tree(true, true));
    await size(400, 800);
    await advance(SETTLE);

    await view.rerender(tree(true, false));
    expect(layerView()).not.toBeNull();
    expect(nativeModal()).toBeNull();

    await view.rerender(tree(false, false));
    await advance(SETTLE);
    await view.rerender(tree(true, false));
    expect(layerView()).toBeNull();
    expect(nativeModal()).not.toBeNull();
  });
});
