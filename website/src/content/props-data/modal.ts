import type { PropRow } from './types';

export const contentProps: PropRow[] = [
  { name: 'isVisible', type: 'boolean', default: 'required', description: 'Shows the modal when `true`, and hides it when `false`.' },
  { name: 'children', type: 'ReactNode', default: 'required', description: 'Sets the content of the modal.' },
  {
    name: 'style',
    type: 'ViewStyle',
    default: 'undefined',
    description: 'Styles the content container, which fills the screen, centers its children and has a margin of 5% of the width.',
  },
  {
    name: 'coverScreen',
    type: 'boolean',
    default: 'true',
    description: 'Renders the modal above the whole app. With `false`, the modal renders in place and fills its parent.',
  },
  {
    name: 'stackable',
    type: 'boolean',
    default: 'false',
    description: 'Shows the modal in a layer over the app, so that several modals can be shown at once. It needs the native code of the library.',
  },
  { name: 'avoidKeyboard', type: 'boolean', default: 'false', description: 'Moves the content out of the way of the keyboard.' },
  {
    name: 'testID',
    type: 'string',
    default: 'undefined',
    description: 'Sets the test ID of the modal. With `coverScreen={false}`, it is the test ID of the container.',
  },
  {
    name: 'deviceWidth',
    type: 'number',
    default: 'window width',
    description: 'Overrides the width used for the margin and for the distance of the slides.',
  },
  { name: 'deviceHeight', type: 'number', default: 'window height', description: 'Overrides the height used for the distance of the slides.' },
];

export const animationProps: PropRow[] = [
  { name: 'animationIn', type: 'AnimationName | CustomAnimation', default: "'slideInUp'", description: 'Sets the animation that shows the content.' },
  { name: 'animationInTiming', type: 'number', default: '300', description: 'Sets the duration of `animationIn`, in milliseconds.' },
  { name: 'animationOut', type: 'AnimationName | CustomAnimation', default: "'slideOutDown'", description: 'Sets the animation that hides the content.' },
  { name: 'animationOutTiming', type: 'number', default: '300', description: 'Sets the duration of `animationOut`, in milliseconds.' },
  {
    name: 'useNativeDriver',
    type: 'boolean',
    default: 'chosen from the animations',
    description:
      "Runs the animations of the content on the native driver. By default the modal uses it when both animations allow it, and never on the web. With `true`, the modal skips any property the native driver can't animate.",
  },
  {
    name: 'useNativeDriverForBackdrop',
    type: 'boolean',
    default: 'true, false on the web',
    description: 'Fades the backdrop on the native driver, whatever the value of `useNativeDriver`.',
  },
];

export const backdropProps: PropRow[] = [
  { name: 'hasBackdrop', type: 'boolean', default: 'true', description: 'Shows a backdrop behind the content.' },
  { name: 'backdropColor', type: 'ColorValue', default: "'black'", description: 'Sets the color of the backdrop.' },
  { name: 'backdropOpacity', type: 'number', default: '0.7', description: 'Sets the opacity of the backdrop once the modal is shown.' },
  { name: 'backdropTransitionInTiming', type: 'number', default: '300', description: 'Sets the duration of the fade in of the backdrop, in milliseconds.' },
  { name: 'backdropTransitionOutTiming', type: 'number', default: '300', description: 'Sets the duration of the fade out of the backdrop, in milliseconds.' },
  {
    name: 'customBackdrop',
    type: 'ReactNode',
    default: 'undefined',
    description: 'Replaces the backdrop with your element, which fades to `backdropOpacity` and handles its own presses.',
  },
  {
    name: 'backdropAccessibilityLabel',
    type: 'string',
    default: 'undefined',
    description: 'Makes the backdrop a button that screen readers announce with this label, when `onBackdropPress` is set.',
  },
  { name: 'backdropTestID', type: 'string', default: 'undefined', description: 'Sets the test ID of the backdrop.' },
];

export const eventProps: PropRow[] = [
  { name: 'onModalWillShow', type: '() => void', default: 'undefined', description: 'Called when the modal starts to show.' },
  { name: 'onModalShow', type: '() => void', default: 'undefined', description: 'Called when the modal is fully shown.' },
  { name: 'onModalWillHide', type: '() => void', default: 'undefined', description: 'Called when the modal starts to hide.' },
  {
    name: 'onModalHide',
    type: '() => void',
    default: 'undefined',
    description: 'Called when the modal is fully hidden, or removed from the screen while it is shown.',
  },
  { name: 'onShow', type: '(event) => void', default: 'undefined', description: 'Called when the native modal is on screen, before the content animates in.' },
  { name: 'onBackdropPress', type: '() => void', default: 'undefined', description: 'Called when the backdrop is pressed.' },
  { name: 'onBackButtonPress', type: '() => void', default: 'undefined', description: 'Called when the Android back button is pressed.' },
];

export const swipeProps: PropRow[] = [
  {
    name: 'swipeDirection',
    type: 'Direction | Direction[]',
    default: 'undefined',
    description: "Sets where the modal can be swiped: `'up'`, `'down'`, `'left'`, `'right'`, or several of them.",
  },
  { name: 'swipeThreshold', type: 'number', default: '100', description: 'Sets the distance, in points, after which a swipe completes.' },
  { name: 'panResponderThreshold', type: 'number', default: '4', description: 'Sets the distance, in points, before a touch becomes a swipe.' },
  { name: 'onSwipeStart', type: '(gestureState) => void', default: 'undefined', description: 'Called when a swipe starts.' },
  { name: 'onSwipeMove', type: '(percentageShown, gestureState) => void', default: 'undefined', description: 'Called on each move of a swipe.' },
  {
    name: 'onSwipeComplete',
    type: '({ swipingDirection }, gestureState) => void',
    default: 'undefined',
    description: 'Called when a swipe passes `swipeThreshold`. Hide the modal here, or the content goes back in place.',
  },
  { name: 'onSwipeCancel', type: '(gestureState) => void', default: 'undefined', description: 'Called when a swipe ends before `swipeThreshold`.' },
  {
    name: 'propagateSwipe',
    type: 'boolean | ((event, gestureState) => boolean)',
    default: 'false',
    description: 'Passes touches on to the children, for example a `ScrollView`.',
  },
  { name: 'scrollTo', type: '({ x?, y?, animated }) => void', default: 'undefined', description: 'Called to scroll the content of a scrollable modal.' },
  {
    name: 'scrollOffset',
    type: 'number',
    default: '0',
    description: 'Tells the modal how far the content is scrolled. Over `0`, a swipe scrolls the content and the modal stays open.',
  },
  { name: 'scrollOffsetMax', type: 'number', default: '0', description: 'Sets the offset after which scrolling resists.' },
  { name: 'scrollHorizontal', type: 'boolean', default: 'false', description: 'Tells the modal that the content scrolls horizontally.' },
];

export const androidProps: PropRow[] = [
  { name: 'statusBarTranslucent', type: 'boolean', default: 'false', description: 'Draws the modal under the status bar.' },
  { name: 'navigationBarTranslucent', type: 'boolean', default: 'undefined', description: 'Draws the modal under the navigation bar.' },
  { name: 'hardwareAccelerated', type: 'boolean', default: 'undefined', description: 'Turns on hardware acceleration for the window of the modal.' },
];

export const iosProps: PropRow[] = [
  {
    name: 'supportedOrientations',
    type: 'Orientation[]',
    default: "['portrait', 'landscape']",
    description: 'Sets the orientations the modal can rotate to.',
  },
  { name: 'presentationStyle', type: 'PresentationStyle', default: 'undefined', description: 'Sets how the system presents the modal.' },
  { name: 'onOrientationChange', type: '(event) => void', default: 'undefined', description: 'Called when the orientation changes while the modal is shown.' },
  { name: 'onDismiss', type: '() => void', default: 'undefined', description: 'Called when the system has dismissed the modal.' },
];
