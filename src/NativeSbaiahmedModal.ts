import { TurboModuleRegistry, type TurboModule } from 'react-native';

// The native code of the modal. It is only read by the code generator of
// React Native: native.ts finds the module at run time without importing
// this file, because `TurboModuleRegistry` does not exist on the web.
export interface Spec extends TurboModule {
  /**
   * Plays the entrance or the exit of a modal: it moves the animated values
   * that are attached to `viewTag` from where they are to `to`. `frames` and
   * `backdropFrames` are the easings, sampled 60 times a second. With `wait`
   * of 0 or more, it first waits until the view is on screen, for at most
   * that many milliseconds.
   *
   * With a `program`, native code also places the view itself on every
   * frame: it works out the opacity and the transform from the program and
   * sets them on the view. An empty program leaves the view alone. On iOS
   * it then also hands the play to Core Animation, for the view and for the
   * view of the backdrop, `backdropTag`, which is -1 when there is none.
   *
   * `onEnd` gets 1 when it finished, 0 when another call replaced it, 2 when
   * the values could not be moved, and 3 when the view could not be placed.
   */
  play(
    viewTag: number,
    from: number,
    to: number,
    duration: number,
    frames: Array<number>,
    backdropDuration: number,
    backdropFrames: Array<number>,
    wait: number,
    program: Array<number>,
    backdropTag: number,
    onEnd: (result: number) => void
  ): void;
  /** Places a view where a program puts it for a progress, at once. */
  pose(viewTag: number, program: Array<number>, progress: number): void;
  /** Stops where it is. With `forget`, the position is dropped too. */
  stop(viewTag: number, forget: boolean): void;
  /**
   * How long ago the last `play` began to move, in milliseconds. It is -1
   * for a view that native code knows nothing about.
   */
  elapsed(viewTag: number): number;
  /** Sends one value to the animated values attached to view -1. */
  probe(): void;

  /** Observes the touches on a view, so that a swipe on it can be followed. */
  watch(viewTag: number): void;
  unwatch(viewTag: number): void;
  /**
   * Starts to follow the touch that is down on a watched view. The direction
   * is 0 for up, 1 for down, 2 for left and 3 for right. Returns false when
   * native code does not see that touch.
   */
  begin(
    viewTag: number,
    direction: number,
    x0: number,
    y0: number,
    width: number,
    height: number,
    timestamp: number
  ): boolean;
  /** Stops, and returns where the content was left. */
  end(viewTag: number): { moved: boolean; offset: number; shown: number };

  /**
   * Whether the app has the native view that shows a modal in a layer over
   * the app. An app built from an older version of the library has this
   * module without that view.
   */
  hasLayer(): boolean;
}

export default TurboModuleRegistry.get<Spec>('SbaiahmedModal');
