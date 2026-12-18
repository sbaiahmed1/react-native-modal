import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StrictMode } from 'react';
import { Text } from 'react-native';

import Modal, { ReactNativeModal } from '../index';
import type { ModalProps } from '../index';

type Callbacks = Pick<
  ModalProps,
  'onModalWillShow' | 'onModalShow' | 'onModalWillHide' | 'onModalHide'
>;

const setup = () => {
  const calls: string[] = [];
  const callbacks: Callbacks = {
    onModalWillShow: () => calls.push('willShow'),
    onModalShow: () => calls.push('show'),
    onModalWillHide: () => calls.push('willHide'),
    onModalHide: () => calls.push('hide'),
  };
  return { calls, callbacks };
};

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

// Long enough for the presentation timeout and a 300 ms animation.
const SETTLE = 1000;

const content = <Text>content</Text>;

const realRequestAnimationFrame = global.requestAnimationFrame;

beforeEach(() => {
  jest.useFakeTimers();
  // The preset schedules frames 0 ms apart, which never advances the fake
  // clock. Space them out so that JS-driven animations take their duration.
  global.requestAnimationFrame = (callback) =>
    setTimeout(() => callback(Date.now()), 16) as unknown as number;
});

afterEach(() => {
  global.requestAnimationFrame = realRequestAnimationFrame;
  jest.useRealTimers();
});

describe('ReactNativeModal', () => {
  it('is the default export', () => {
    expect(Modal).toBe(ReactNativeModal);
  });

  it('renders nothing visible while hidden', async () => {
    await render(<Modal isVisible={false}>{content}</Modal>);
    expect(screen.queryByText('content')).toBeNull();
  });

  it('shows, then hides, and calls the callbacks in order', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal isVisible={false} {...callbacks}>
        {content}
      </Modal>
    );
    expect(calls).toEqual([]);

    await view.rerender(
      <Modal isVisible {...callbacks}>
        {content}
      </Modal>
    );
    expect(screen.getByText('content')).toBeTruthy();
    expect(calls).toEqual(['willShow']);
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);

    await view.rerender(
      <Modal isVisible={false} {...callbacks}>
        {content}
      </Modal>
    );
    expect(calls).toEqual(['willShow', 'show', 'willHide']);
    // The content stays mounted during the exit animation.
    expect(screen.getByText('content')).toBeTruthy();
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show', 'willHide', 'hide']);
    expect(screen.queryByText('content')).toBeNull();
  });

  it('animates in when mounted visible', async () => {
    const { calls, callbacks } = setup();
    await render(
      <Modal isVisible {...callbacks}>
        {content}
      </Modal>
    );
    expect(calls).toEqual(['willShow']);
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('calls each callback once under StrictMode', async () => {
    const { calls, callbacks } = setup();
    await render(
      <StrictMode>
        <Modal isVisible {...callbacks}>
          {content}
        </Modal>
      </StrictMode>
    );
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);
  });

  it('reverses when hidden in the middle of the entrance', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal
        isVisible
        coverScreen={false}
        useNativeDriver={false}
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(100);
    await view.rerender(
      <Modal
        isVisible={false}
        coverScreen={false}
        useNativeDriver={false}
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'willHide', 'hide']);
    expect(screen.queryByText('content')).toBeNull();
  });

  it('comes back when shown again in the middle of the exit', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal
        isVisible
        coverScreen={false}
        useNativeDriver={false}
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    await view.rerender(
      <Modal
        isVisible={false}
        coverScreen={false}
        useNativeDriver={false}
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(100);
    await view.rerender(
      <Modal
        isVisible
        coverScreen={false}
        useNativeDriver={false}
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show', 'willHide', 'willShow', 'show']);
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('ends in the last requested state after rapid toggling', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal isVisible={false} {...callbacks}>
        {content}
      </Modal>
    );
    for (const isVisible of [true, false, true, false, true]) {
      await view.rerender(
        <Modal isVisible={isVisible} {...callbacks}>
          {content}
        </Modal>
      );
      await advance(20);
    }
    await advance(SETTLE);
    expect(calls[calls.length - 1]).toBe('show');
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('reports onModalHide when unmounted while visible', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal isVisible {...callbacks}>
        {content}
      </Modal>
    );
    await advance(SETTLE);
    await view.unmount();
    await advance(10);
    expect(calls).toEqual(['willShow', 'show', 'hide']);
  });

  it('does not report onModalHide when unmounted while hidden', async () => {
    const { calls, callbacks } = setup();
    const view = await render(
      <Modal isVisible={false} {...callbacks}>
        {content}
      </Modal>
    );
    await view.unmount();
    await advance(10);
    expect(calls).toEqual([]);
  });

  it('calls onBackdropPress', async () => {
    const onBackdropPress = jest.fn();
    await render(
      <Modal
        isVisible
        backdropTestID="backdrop"
        onBackdropPress={onBackdropPress}
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    await fireEvent.press(screen.getByTestId('backdrop'));
    expect(onBackdropPress).toHaveBeenCalledTimes(1);
  });

  it('renders no backdrop with hasBackdrop={false}', async () => {
    await render(
      <Modal isVisible hasBackdrop={false} backdropTestID="backdrop">
        {content}
      </Modal>
    );
    expect(screen.queryByTestId('backdrop')).toBeNull();
  });

  it('renders a custom backdrop', async () => {
    await render(
      <Modal isVisible customBackdrop={<Text>custom</Text>}>
        {content}
      </Modal>
    );
    expect(screen.getByText('custom')).toBeTruthy();
  });

  it('renders in place with coverScreen={false}', async () => {
    await render(
      <Modal isVisible coverScreen={false} testID="modal">
        {content}
      </Modal>
    );
    expect(screen.getByTestId('modal')).toBeTruthy();
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('accepts a custom animation and warns about an unknown one', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await render(
      <Modal
        isVisible
        animationIn={{ from: { opacity: 0, scale: 0.5 }, 0.5: { scale: 1.2 } }}
        // @ts-expect-error not a supported animation name
        animationOut="nope"
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(screen.getByText('content')).toBeTruthy();
    expect(warn).not.toHaveBeenCalled();

    await screen.rerender(
      <Modal
        isVisible={false}
        // @ts-expect-error not a supported animation name
        animationOut="nope"
      >
        {content}
      </Modal>
    );
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('animates layout properties, and changes driver while hidden', async () => {
    const { calls, callbacks } = setup();
    const grow = { from: { height: 0 }, to: { height: 200 } };
    await render(
      <Modal isVisible={false} {...callbacks}>
        {content}
      </Modal>
    );
    await screen.rerender(
      <Modal isVisible animationIn={grow} {...callbacks}>
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual(['willShow', 'show']);

    await screen.rerender(
      <Modal isVisible={false} animationIn={grow} {...callbacks}>
        {content}
      </Modal>
    );
    await advance(SETTLE);
    await screen.rerender(
      <Modal
        isVisible
        animationIn="tada"
        animationOut="flipOutY"
        {...callbacks}
      >
        {content}
      </Modal>
    );
    await advance(SETTLE);
    expect(calls).toEqual([
      'willShow',
      'show',
      'willHide',
      'hide',
      'willShow',
      'show',
    ]);
  });

  it('gives testID to the native modal', async () => {
    await render(
      <Modal isVisible testID="modal">
        {content}
      </Modal>
    );
    expect(screen.getByTestId('modal')).toBeTruthy();
  });
});
