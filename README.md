<h1 align="center">React Native modal</h1>

<p align="center">
  An animated modal for React Native, with 62 animations, swipe to close and keyboard avoidance.<br />
  A maintained rewrite of <a href="https://github.com/react-native-modal/react-native-modal"><code>react-native-modal</code></a> that keeps the same props.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-7b3cff" /></a>
  <img alt="Platforms: iOS, Android and web" src="https://img.shields.io/badge/platforms-iOS%20%7C%20Android%20%7C%20web-7b3cff" />
  <img alt="No runtime dependencies" src="https://img.shields.io/badge/dependencies-0-7b3cff" />
  <img alt="Written in TypeScript" src="https://img.shields.io/badge/types-TypeScript-7b3cff" />
  <img alt="Works in Expo Go" src="https://img.shields.io/badge/Expo%20Go-ready-7b3cff" />
</p>

<p align="center">
  <a href="docs/assets/promo.mp4">
    <img src="docs/assets/promo.gif" alt="A short film of the modal playing its animations on iOS and Android" width="100%" />
  </a>
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#migrating-from-react-native-modal">Migrating</a> ·
  <a href="#recipes">Recipes</a> ·
  <a href="#animations">Animations</a> ·
  <a href="#props">Props</a> ·
  <a href="docs/assets/promo.mp4">Film with sound</a>
</p>

## Features

| Feature                | Description                                                        |
| ---------------------- | ------------------------------------------------------------------ |
| **62 animations**      | Slides, fades, zooms, bounces, flips and more, all by name.        |
| **Your own keyframes** | Animate any style property, with 29 named easings.                 |
| **Interruptible**      | A modal that hides while it slides in reverses from where it is.   |
| **Swipe to close**     | Swipe in any direction, with a scrollable sheet when you need one. |
| **Keyboard avoidance** | The content moves out of the way of the keyboard.                  |
| **Modals on modals**   | With `stackable`, a second modal opens over the first, on iOS too. |
| **Smooth under load**  | Animations run on the native driver, away from your JavaScript.    |
| **No dependencies**    | Everything is built on the `Animated` API of React Native.         |
| **Drop-in**            | The props of `react-native-modal` work as they are.                |

## Installation

```sh
npm install @sbaiahmed1/react-native-modal
```

Requirements:

- React Native 0.81 or later.
- Its native code needs React Native 0.82 or later, where every app uses the
  New Architecture. It is tested on React Native 0.82 to 0.88. On React
  Native 0.81, the modal runs without it.
- iOS, Android and web.
- It works in Expo Go and on the web, where it runs without its native code.

## Quick start

Show a modal, and close it from the backdrop or the Android back button:

```tsx
import { useState } from 'react';
import { Button, Text, View } from 'react-native';
import Modal from '@sbaiahmed1/react-native-modal';

export function Example() {
  const [isVisible, setVisible] = useState(false);
  const close = () => setVisible(false);

  return (
    <View>
      <Button title="Show" onPress={() => setVisible(true)} />
      <Modal
        isVisible={isVisible}
        onBackdropPress={close}
        onBackButtonPress={close}
      >
        <View
          style={{ backgroundColor: 'white', borderRadius: 16, padding: 20 }}
        >
          <Text>Hello</Text>
        </View>
      </Modal>
    </View>
  );
}
```

The [example app](example/src) shows every feature, and has a playground to
try each animation. It also has a page with the modal inside a native stack
of `react-native-screens`, with gestures of `react-native-gesture-handler` in
its content. Run it with `yarn example start`.

## Migrating from react-native-modal

Change the import:

```diff
- import Modal from 'react-native-modal';
+ import Modal from '@sbaiahmed1/react-native-modal';
```

To keep the old import in a large app, alias the package in `package.json`:

```json
{
  "dependencies": {
    "react-native-modal": "npm:@sbaiahmed1/react-native-modal"
  }
}
```

Then check this list:

- **Animations.** `react-native-animatable` is not a dependency anymore. Its
  animation names, its easing names and its custom animation objects work as
  before. An unknown name falls back to a fade. Animations registered with
  `registerAnimation` of `react-native-animatable` are not seen: pass the
  object to `animationIn` or `animationOut` instead.
- **`useNativeDriver`** is on by default when both animations allow it.
  The backdrop always fades on the native driver, unless
  `useNativeDriverForBackdrop` is `false`. `hideModalContentWhileAnimating`
  is accepted and does nothing.
- **`onModalHide`** is also called when the modal is removed from the screen
  while it is shown.
- **`onSwipeComplete`** without hiding the modal puts the content back in
  place. The deprecated `onSwipe` still works.
- **Swipes** are ignored while the modal animates in or out.
- **A modal that is hiding shows again at once** when `isVisible` becomes
  `true`. The same goes for hiding a modal that is still showing.
- The component is a function component. Props are optional in TypeScript,
  apart from `isVisible` and `children`.

## Recipes

### Bottom sheet

Put the content at the bottom, and close on a swipe down:

```tsx
<Modal
  isVisible={isVisible}
  style={{ justifyContent: 'flex-end', margin: 0 }}
  swipeDirection="down"
  onSwipeComplete={close}
>
  {/* content */}
</Modal>
```

### Scrollable sheet

Tell the modal where the list is scrolled, so that it knows when to scroll
and when to close:

```tsx
const scrollView = useRef<ScrollView>(null);
const [scrollOffset, setScrollOffset] = useState(0);

<Modal
  isVisible={isVisible}
  style={{ justifyContent: 'flex-end', margin: 0 }}
  swipeDirection="down"
  onSwipeComplete={close}
  propagateSwipe
  scrollTo={(position) => scrollView.current?.scrollTo(position)}
  scrollOffset={scrollOffset}
  scrollOffsetMax={400}
>
  <ScrollView
    ref={scrollView}
    scrollEventThrottle={16}
    onScroll={(event) => setScrollOffset(event.nativeEvent.contentOffset.y)}
  >
    {/* items */}
  </ScrollView>
</Modal>;
```

A swipe that starts on the list scrolls the list. To close the modal, swipe
from outside the list, on a handle for example.

### Another animation

Pass the name of an animation for each direction:

```tsx
<Modal
  isVisible={isVisible}
  animationIn="bounceInUp"
  animationOut="zoomOutDown"
  animationInTiming={600}
  animationOutTiming={400}
>
  {/* content */}
</Modal>
```

### Text input

Move the content above the keyboard:

```tsx
<Modal isVisible={isVisible} avoidKeyboard>
  <TextInput placeholder="Type here" />
</Modal>
```

### Without a native modal

Render the modal in place, inside its parent, instead of above the whole app:

```tsx
<Modal isVisible={isVisible} coverScreen={false}>
  {/* content */}
</Modal>
```

### A modal on top of a modal

On iOS, a second modal doesn't appear while a first one is shown, unless it's
declared inside the first one. React Native shows each modal in a native
modal window, and iOS shows one such window at a time.

With `stackable`, the modal is shown in a layer over the app instead. Any
number of layers can be shown at once, and the last one to open is on top:

```tsx
<Modal isVisible={isListVisible} stackable>
  {/* content */}
</Modal>
<Modal isVisible={isConfirmVisible} stackable>
  {/* content */}
</Modal>
```

Set `stackable` on every modal that can be on screen with another one. You
can then also close one modal and open another in the same update.

`stackable` needs the native code of the library, on React Native 0.82 to
0.88.
Rebuild your app after you install or update the library. The prop does
nothing, and the modal is shown as before, in Expo Go, on the web, in an app
that was built before the update, on another version of React Native, after
`setNativeEngine(false)` and with `coverScreen={false}`.

The animations, the swipes and the callbacks stay the same. These things
differ:

- `statusBarTranslucent`, `navigationBarTranslucent`, `presentationStyle`,
  `supportedOrientations`, `hardwareAccelerated` and `onOrientationChange`
  have no effect. The layer covers the area that your app draws in.
- An alert, the `Modal` of React Native or a modal without `stackable` that
  opens from inside a stackable modal is shown above it.
- On Android, native modal windows are always above the layers. When a modal
  of the library without `stackable` is on screen, a stackable modal opens in
  a native modal window too, so that it's on top. The same goes for two
  modals that open in the same update, when the one without `stackable` is
  declared first. When the `Modal` of React Native is on screen, a stackable
  modal opens under it, unless it's declared inside it.
- On Android, with `avoidKeyboard`, the modal adds the padding for the
  keyboard itself, as it does on iOS.
- A stackable modal belongs to the screen it's declared in. When a navigator
  takes that screen off the display, as a push in a native stack of
  `react-native-screens` does, the modal goes with it, and it's back when the
  screen is. Several modals come back in the order they opened. A native
  modal does the same on Android. On iOS, it stays over the new screen.

With `react-native-gesture-handler` on Android, wrap the content of the modal
in `GestureHandlerRootView`, with or without `stackable`. Gestures in the
content don't start without it. The root view fills its parent by default:
give it `style={{ flex: 0 }}` to keep the size of your content.

## Animations

The 62 animation names are the ones of `react-native-animatable`, with the
same motion:

| Group     | Names                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------- |
| Slide     | `slideIn` and `slideOut`, followed by `Up`, `Down`, `Left` or `Right`                           |
| Fade      | `fadeIn`, `fadeOut`, and both with `Up`, `Down`, `Left`, `Right` or the `Big` form              |
| Zoom      | `zoomIn`, `zoomOut`, and both with `Up`, `Down`, `Left` or `Right`                              |
| Bounce    | `bounceIn`, `bounceOut`, and both with `Up`, `Down`, `Left` or `Right`                          |
| Flip      | `flipInX`, `flipInY`, `flipOutX`, `flipOutY`                                                    |
| Speed     | `lightSpeedIn`, `lightSpeedOut`                                                                 |
| Attention | `bounce`, `flash`, `jello`, `pulse`, `rotate`, `rubberBand`, `shake`, `swing`, `tada`, `wobble` |

`fadeInUpBig` is an example of the `Big` form. The slides move the content by
the size of the window. `ANIMATION_NAMES` is the list of names.

### Custom animations

A custom animation is an object of keyframes. Use `from` and `to`, and any
number between `0` and `1` for the frames in between:

```tsx
<Modal
  isVisible={isVisible}
  animationIn={{
    easing: 'ease-out-back',
    from: { opacity: 0, scale: 0.6, rotate: '-20deg' },
    0.7: { scale: 1.05 },
    to: { opacity: 1, scale: 1, rotate: '0deg' },
  }}
  animationOut={{ from: { opacity: 1 }, to: { opacity: 0 } }}
>
  {/* content */}
</Modal>
```

- **Keyframes** take any style property. Write a transform as a plain key,
  such as `translateY: 100`, or in a `transform` array. A property keeps the
  value of its first keyframe before it, and of its last keyframe after it.
- **`easing`** is a function or one of the 29 names of `EasingName`, such as
  `'linear'`, `'ease-in-out'` or `'ease-out-back'`. The default is `'ease'`.
- **`style`** is a style that applies, without animating, while the animation
  is in use.

### Smooth animations

Opacity, transforms, colors, border radii and shadows animate on the native
driver. They stay smooth while your JavaScript is busy.

An animation that changes another property, such as `height`, runs on the
JS thread instead, and can stutter while the app is busy. The backdrop still
fades on the native driver.

On a mid-range Android phone, with the JS thread blocked 60% of the time,
the default slide drew every frame on the native driver, and about 77% of
them with `useNativeDriver={false}`. The measure is the number of frames
drawn over ten open and close cycles, read with `dumpsys gfxinfo`, in Expo Go
with a production bundle.

### Native engine

The library has native code for iOS and Android. In an app that is built
with it, native code plays the entrance and the exit of a modal, and follows
a swipe:

- Native code works out where the content is on every frame and sets it on
  the view. JavaScript only says which animation to play.
- On iOS, the system plays the entrance and the exit outside your app. The
  modal keeps moving while the main thread of your app is busy.
- On Android, the entrance starts as soon as the modal is on screen, without
  waiting for your JavaScript.
- On both platforms, once a swipe has started, the content stays under the
  finger while your JavaScript is busy.

The animations, the props and the callbacks stay the same. Two things differ:

- `onSwipeMove` is called after the content has moved, so a view that you
  move from it trails the content.
- React Native's `Animated` plays an animation that changes a color, and any
  animation of a modal whose `style` has a percentage or an `Animated` value
  in its `transform` or `opacity`. It looks the same, and it waits while the
  main thread is busy.

Rebuild your iOS and Android apps after you install or update the library.
An app on React Native 0.82 or later then has the native code. Native code
places the content itself on React Native 0.82 to 0.88, the versions it is
tested on. On a later version, React Native's `Animated` places it.

Without the native code, the modal works as it did before it had any:
`Animated` plays the entrance and the exit, and JavaScript follows a swipe.
That is the case on React Native 0.81, in Expo Go, on the web, and in an app
that was built before the update.

To turn the native code off:

```tsx
import { setNativeEngine } from '@sbaiahmed1/react-native-modal';

setNativeEngine(false);
```

## Props

Only `isVisible` and `children` are required. Select a group to open it.

<details open>
<summary><b>Content</b></summary>

| Name                          | Type        | Default     | Description                                                                                                     |
| ----------------------------- | ----------- | ----------- | --------------------------------------------------------------------------------------------------------------- |
| `isVisible`                   | `boolean`   | required    | Shows the modal when `true`, and hides it when `false`.                                                         |
| `children`                    | `ReactNode` | required    | Sets the content of the modal.                                                                                  |
| `style`                       | `ViewStyle` |             | Styles the content container, which fills the screen, centers its children and has a margin of 5% of the width. |
| `coverScreen`                 | `boolean`   | `true`      | Renders the modal above the whole app. With `false`, the modal renders in place and fills its parent.           |
| `stackable`                   | `boolean`   | `false`     | Shows the modal in a layer over the app, so that several modals can be shown at once.                           |
| `avoidKeyboard`               | `boolean`   | `false`     | Moves the content out of the way of the keyboard.                                                               |
| `testID`                      | `string`    |             | Sets the test ID of the modal.                                                                                  |
| `deviceWidth`, `deviceHeight` | `number`    | window size | Override the size used for the margin and for the distance of the slides.                                       |

</details>

<details>
<summary><b>Animation</b></summary>

| Name                         | Type           | Default                                     | Description                                                                                                                         |
| ---------------------------- | -------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `animationIn`                | name or object | `'slideInUp'`                               | Sets the animation that shows the content.                                                                                          |
| `animationInTiming`          | `number`       | `300`                                       | Sets the duration of `animationIn`, in milliseconds.                                                                                |
| `animationOut`               | name or object | `'slideOutDown'`                            | Sets the animation that hides the content.                                                                                          |
| `animationOutTiming`         | `number`       | `300`                                       | Sets the duration of `animationOut`, in milliseconds.                                                                               |
| `useNativeDriver`            | `boolean`      | see [Smooth animations](#smooth-animations) | Runs the animations of the content on the native driver. With `true`, the modal skips any property the native driver can't animate. |
| `useNativeDriverForBackdrop` | `boolean`      | `true`, `false` on web                      | Fades the backdrop on the native driver.                                                                                            |

</details>

<details>
<summary><b>Backdrop</b></summary>

| Name                          | Type         | Default   | Description                                                                                              |
| ----------------------------- | ------------ | --------- | -------------------------------------------------------------------------------------------------------- |
| `hasBackdrop`                 | `boolean`    | `true`    | Shows a backdrop behind the content.                                                                     |
| `backdropColor`               | `ColorValue` | `'black'` | Sets the color of the backdrop.                                                                          |
| `backdropOpacity`             | `number`     | `0.7`     | Sets the opacity of the backdrop once the modal is shown.                                                |
| `backdropTransitionInTiming`  | `number`     | `300`     | Sets the duration of the fade in of the backdrop, in milliseconds.                                       |
| `backdropTransitionOutTiming` | `number`     | `300`     | Sets the duration of the fade out of the backdrop, in milliseconds.                                      |
| `customBackdrop`              | `ReactNode`  |           | Replaces the backdrop with your element, which fades to `backdropOpacity` and handles its own presses.   |
| `backdropAccessibilityLabel`  | `string`     |           | Makes the backdrop a button that screen readers announce with this label, when `onBackdropPress` is set. |
| `backdropTestID`              | `string`     |           | Sets the test ID of the backdrop.                                                                        |

</details>

<details>
<summary><b>Events</b></summary>

| Name                | Type         | Default | Description                                                                          |
| ------------------- | ------------ | ------- | ------------------------------------------------------------------------------------ |
| `onModalWillShow`   | `() => void` |         | Called when the modal starts to show.                                                |
| `onModalShow`       | `() => void` |         | Called when the modal is fully shown.                                                |
| `onModalWillHide`   | `() => void` |         | Called when the modal starts to hide.                                                |
| `onModalHide`       | `() => void` |         | Called when the modal is fully hidden, or removed from the screen while it is shown. |
| `onBackdropPress`   | `() => void` |         | Called when the backdrop is pressed.                                                 |
| `onBackButtonPress` | `() => void` |         | Called when the Android back button is pressed.                                      |

</details>

<details>
<summary><b>Swipe and scroll</b></summary>

| Name                    | Type                                           | Default | Description                                                                                          |
| ----------------------- | ---------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `swipeDirection`        | direction or array                             |         | Sets where the modal can be swiped: `'up'`, `'down'`, `'left'`, `'right'`, or several of them.       |
| `swipeThreshold`        | `number`                                       | `100`   | Sets the distance, in points, after which a swipe completes.                                         |
| `panResponderThreshold` | `number`                                       | `4`     | Sets the distance, in points, before a touch becomes a swipe.                                        |
| `onSwipeStart`          | `(gestureState) => void`                       |         | Called when a swipe starts.                                                                          |
| `onSwipeMove`           | `(percentageShown, gestureState) => void`      |         | Called on each move of a swipe.                                                                      |
| `onSwipeComplete`       | `({ swipingDirection }, gestureState) => void` |         | Called when a swipe passes `swipeThreshold`. Hide the modal here, or the content goes back in place. |
| `onSwipeCancel`         | `(gestureState) => void`                       |         | Called when a swipe ends before `swipeThreshold`.                                                    |
| `propagateSwipe`        | `boolean` or function                          | `false` | Passes touches on to the children, for example a `ScrollView`.                                       |
| `scrollTo`              | `({ x?, y?, animated }) => void`               |         | Called to scroll the content of a scrollable modal.                                                  |
| `scrollOffset`          | `number`                                       | `0`     | Tells the modal how far the content is scrolled. Over `0`, a swipe scrolls instead of closing.       |
| `scrollOffsetMax`       | `number`                                       | `0`     | Sets the offset after which scrolling resists.                                                       |
| `scrollHorizontal`      | `boolean`                                      | `false` | Tells the modal that the content scrolls horizontally.                                               |

</details>

<details>
<summary><b>Android system bars</b></summary>

| Name                       | Type      | Default | Description                               |
| -------------------------- | --------- | ------- | ----------------------------------------- |
| `statusBarTranslucent`     | `boolean` | `false` | Draws the modal under the status bar.     |
| `navigationBarTranslucent` | `boolean` |         | Draws the modal under the navigation bar. |

Set both to make the backdrop cover the whole screen. Content at an edge of
the screen, such as a bottom sheet, then needs its own safe area padding.

</details>

The modal also takes `hardwareAccelerated`, `supportedOrientations`,
`presentationStyle`, `onOrientationChange`, `onDismiss` and `onShow` from the
[`Modal`](https://reactnative.dev/docs/modal) of React Native, and passes any
other `View` prop to the content container.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## Credits

This library takes its inspiration from:

- [`react-native-modal`](https://github.com/react-native-modal/react-native-modal)
  by Matteo Mazzarolo, Anthony Cyrille and its contributors. The props, the
  swipe behavior and the defaults come from that project.
- [`react-native-animatable`](https://github.com/oblador/react-native-animatable)
  by Joel Arvidsson and its contributors. The animations, the easing names
  and the format of custom animations come from that project.

This is an independent package. It is not affiliated with either project.

## License

MIT
