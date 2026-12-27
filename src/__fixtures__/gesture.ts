import { act, screen } from '@testing-library/react-native';

type Point = { x: number; y: number };

type Handlers = {
  [name: string]: (event: unknown) => unknown;
};

/** The view of the modal that holds the swipe handlers. */
export const contentOf = (text = 'content') => {
  let node = screen.getByText(text).parent;
  while (node && !node.props.onMoveShouldSetResponder) {
    node = node.parent;
  }
  if (!node) {
    throw new Error('The content has no swipe handlers.');
  }
  return node;
};

/**
 * One finger on the content of a modal. It calls the responder handlers in
 * the order React Native calls them, with the touch history that
 * `PanResponder` reads.
 */
export const touch = (start: Point, startTime = 1000) => {
  let time = startTime;
  let current = start;
  let previous = start;
  let down = true;
  let fingers = 1;
  let responder = false;

  const handlers = () => contentOf().props as Handlers;

  // Every finger that is down is at the same point: the tests only need how
  // many there are.
  const event = () => {
    const active = down ? fingers : 0;
    const record = () => ({
      touchActive: down,
      startPageX: start.x,
      startPageY: start.y,
      startTimeStamp: startTime,
      currentPageX: current.x,
      currentPageY: current.y,
      currentTimeStamp: time,
      previousPageX: previous.x,
      previousPageY: previous.y,
      previousTimeStamp: time - 16,
    });
    return {
      nativeEvent: {
        touches: Array.from({ length: active }, () => ({
          pageX: current.x,
          pageY: current.y,
        })),
        pageX: current.x,
        pageY: current.y,
        timestamp: time,
      },
      touchHistory: {
        numberActiveTouches: active,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: time,
        touchBank: Array.from({ length: Math.max(fingers, 1) }, record),
      },
    };
  };

  const grant = (now: unknown) => {
    responder = true;
    handlers().onResponderGrant!(now);
  };

  return {
    /** Whether the modal is the responder of the touch. */
    get claimed() {
      return responder;
    },
    get time() {
      return time;
    },
    /** The finger goes down. Returns whether the modal claimed the touch. */
    async down() {
      await act(async () => {
        const now = event();
        handlers().onStartShouldSetResponderCapture!(now);
        if (handlers().onStartShouldSetResponder!(now)) {
          grant(now);
          handlers().onResponderStart?.(now);
        }
      });
      return responder;
    },
    /**
     * The finger moves. Returns whether the modal has the touch. `touches`
     * is the number of fingers that are down by then.
     */
    async move(to: Point, touches = 1) {
      await act(async () => {
        fingers = touches;
        previous = current;
        current = to;
        time += 16;
        const now = event();
        if (!responder) {
          handlers().onMoveShouldSetResponderCapture!(now);
          if (handlers().onMoveShouldSetResponder!(now)) {
            grant(now);
          }
        }
        // React Native also sends the move that claimed the touch.
        if (responder) {
          handlers().onResponderMove!(now);
        }
      });
      return responder;
    },
    /** Another finger lands, and nothing moves. */
    async add() {
      await act(async () => {
        fingers += 1;
        time += 16;
        if (responder) {
          handlers().onResponderStart?.(event());
        }
      });
    },
    /** One finger is lifted, and nothing moves. The others stay down. */
    async lift() {
      await act(async () => {
        fingers -= 1;
        time += 16;
        if (responder) {
          handlers().onResponderEnd?.(event());
        }
      });
    },
    async up() {
      await act(async () => {
        time += 16;
        down = false;
        const now = event();
        if (responder) {
          handlers().onResponderEnd?.(now);
          handlers().onResponderRelease!(now);
        }
        responder = false;
      });
    },
    /** Another view takes the touch from the modal. */
    async terminate() {
      await act(async () => {
        time += 16;
        const now = event();
        if (responder) {
          handlers().onResponderTerminate!(now);
        }
        responder = false;
      });
    },
  };
};
