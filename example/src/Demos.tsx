import { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  Modal as CoreModal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Modal from '@sbaiahmed1/react-native-modal';
import type { AnimationName, ModalProps } from '@sbaiahmed1/react-native-modal';

import { block } from './benchmark';
import { Button, Card, colors, styles as ui } from './ui';

// Whether the app was built with the native code of the library.
const hasNativeCode = NativeModules.SbaiahmedModal != null;

export type DemoId =
  | 'playground'
  | 'reel'
  | 'default'
  | 'backdrop'
  | 'inPlace'
  | 'stack'
  | 'sheet'
  | 'scroll'
  | 'sides'
  | 'keyboard'
  | 'fade'
  | 'zoom'
  | 'bounce'
  | 'flip'
  | 'lightSpeed'
  | 'zoomSide'
  | 'custom'
  | 'color'
  | 'layout'
  | 'core'
  | 'defaultJS';

type Demo = { id: DemoId; title: string; note: string };

export const SECTIONS: { title: string; note?: string; demos: Demo[] }[] = [
  {
    title: 'Basics',
    demos: [
      { id: 'default', title: 'Default', note: 'Slides up, centered card' },
      { id: 'backdrop', title: 'Custom backdrop', note: 'Any element' },
      { id: 'inPlace', title: 'In place', note: 'coverScreen={false}' },
      { id: 'stack', title: 'Stacked', note: 'A modal on top of a modal' },
    ],
  },
  {
    title: 'Sheets and gestures',
    demos: [
      { id: 'sheet', title: 'Bottom sheet', note: 'Swipe down to close' },
      { id: 'scroll', title: 'Scrollable sheet', note: 'Scroll, then swipe' },
      { id: 'sides', title: 'Swipe any way', note: 'Four swipe directions' },
      { id: 'keyboard', title: 'Keyboard', note: 'avoidKeyboard' },
    ],
  },
  {
    title: 'Animations',
    note: 'Presets that run on the native driver.',
    demos: [
      { id: 'fade', title: 'Fade', note: 'fadeIn / fadeOut' },
      { id: 'zoom', title: 'Zoom', note: 'zoomIn / zoomOut' },
      { id: 'bounce', title: 'Bounce', note: 'bounceIn / bounceOut' },
      { id: 'flip', title: 'Flip', note: 'flipInX / flipOutX' },
      {
        id: 'lightSpeed',
        title: 'Light speed',
        note: 'lightSpeedIn / lightSpeedOut',
      },
      {
        id: 'zoomSide',
        title: 'Zoom from a side',
        note: 'zoomInDown / zoomOutUp',
      },
    ],
  },
  {
    title: 'Custom animations',
    note: 'Your own keyframes, with any style property.',
    demos: [
      { id: 'custom', title: 'Keyframes', note: 'Rotate, scale and slide' },
      { id: 'color', title: 'Color and radius', note: 'Native driver' },
      { id: 'layout', title: 'Height', note: 'Falls back to the JS driver' },
    ],
  },
  {
    title: 'For comparison',
    demos: [
      {
        id: 'core',
        title: 'React Native Modal',
        note: 'The built-in modal, as a baseline',
      },
      {
        id: 'defaultJS',
        title: 'Default, JS driver',
        note: 'useNativeDriver={false}',
      },
    ],
  },
];

/** What the "Run all" benchmark goes through, in order. */
export const BENCHMARKED: DemoId[] = [
  'core',
  'default',
  'defaultJS',
  'fade',
  'zoom',
  'flip',
  'lightSpeed',
  'zoomSide',
  'layout',
  'color',
];

export type PlaygroundSettings = {
  animationIn: AnimationName;
  animationOut: AnimationName;
  duration: number;
};

export type ReelStep = {
  animationIn: AnimationName;
  animationOut: AnimationName;
};

/** The animations of the showreel, played one after the other. */
export const REEL: ReelStep[] = [
  { animationIn: 'bounceInUp', animationOut: 'bounceOutDown' },
  { animationIn: 'flipInX', animationOut: 'flipOutX' },
  { animationIn: 'zoomInDown', animationOut: 'zoomOutUp' },
  { animationIn: 'lightSpeedIn', animationOut: 'lightSpeedOut' },
  { animationIn: 'fadeInLeftBig', animationOut: 'fadeOutRightBig' },
  { animationIn: 'tada', animationOut: 'zoomOut' },
  { animationIn: 'rubberBand', animationOut: 'flipOutY' },
  { animationIn: 'slideInUp', animationOut: 'slideOutDown' },
];

/** Every modal of the example. At most one is open. */
export function Demos({
  open,
  onClose,
  onLifecycle,
  slow,
  freeze,
  stackable,
  playground,
  reel,
}: {
  open: DemoId | null;
  onClose: () => void;
  onLifecycle: (event: string) => void;
  /** Slow motion makes it possible to look at the frames of an animation. */
  slow: boolean;
  /**
   * Blocks the JS thread for four seconds, just after a modal starts to open
   * and just after a swipe starts.
   */
  freeze: boolean;
  /**
   * Shows every modal in a layer of the library, where React Native would
   * open a native modal window.
   */
  stackable: boolean;
  playground: PlaygroundSettings;
  reel: ReelStep;
}) {
  const [scrollOffset, setScrollOffset] = useState(0);
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const frozen = useRef(false);
  // The second modal of the "Stacked" demo.
  const [second, setSecond] = useState(false);
  if (open !== 'stack' && second) {
    setSecond(false);
  }

  const timing = (animationIn = 300, animationOut = 300) => ({
    animationInTiming: animationIn * (slow ? 10 : 1),
    animationOutTiming: animationOut * (slow ? 10 : 1),
    backdropTransitionInTiming: 300 * (slow ? 10 : 1),
    backdropTransitionOutTiming: 300 * (slow ? 10 : 1),
  });

  // Shared by every demo: the lifecycle log and the usual ways to close.
  const common = (id: DemoId): ModalProps => ({
    isVisible: open === id,
    children: null,
    onBackdropPress: onClose,
    onBackButtonPress: onClose,
    backdropAccessibilityLabel: 'Close',
    backdropTestID: 'backdrop',
    stackable,
    ...timing(),
    onModalWillShow: () => {
      onLifecycle('willShow');
      if (freeze) {
        // As soon as this effect is over: before the native modal can
        // tell JavaScript that it is on screen.
        setTimeout(() => block(4000), 0);
      }
    },
    onModalShow: () => onLifecycle('show'),
    onModalWillHide: () => onLifecycle('willHide'),
    onModalHide: () => onLifecycle('hide'),
    onSwipeStart: () => {
      frozen.current = false;
    },
    onSwipeMove: () => {
      if (freeze && !frozen.current) {
        frozen.current = true;
        // After the first move has reached the UI thread.
        setTimeout(() => block(4000), 50);
      }
    },
  });

  return (
    <>
      <Modal
        {...common('playground')}
        animationIn={playground.animationIn}
        animationOut={playground.animationOut}
        {...timing(playground.duration, playground.duration)}
      >
        <Card title="Playground" onClose={onClose}>
          <Text style={ui.text}>
            {playground.animationIn} in, {playground.animationOut} out,{' '}
            {playground.duration} ms.
          </Text>
        </Card>
      </Modal>

      <Modal
        {...common('reel')}
        navigationBarTranslucent
        statusBarTranslucent
        animationIn={reel.animationIn}
        animationOut={reel.animationOut}
        {...timing(700, 500)}
      >
        <View style={styles.reel}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={styles.reelName}>
            {reel.animationIn}
          </Text>
          <Text style={styles.reelOut}>then {reel.animationOut}</Text>
        </View>
      </Modal>

      <Modal {...common('default')}>
        <Card title="Default modal" onClose={onClose}>
          <Text style={ui.text}>Tap the backdrop or the button.</Text>
        </Card>
      </Modal>

      <Modal {...common('stack')} stackable>
        <Card title="First modal" onClose={onClose}>
          <Text style={ui.text}>
            With stackable, a second modal can open on top of this one. On iOS,
            two native modal windows cannot.
          </Text>
          {hasNativeCode || Platform.OS === 'web' ? null : (
            <Text style={ui.text}>
              This build has no native code, so stackable does nothing here.
              {Platform.OS === 'ios'
                ? ' The second modal does not open.'
                : ' The second modal opens in a native modal window.'}
            </Text>
          )}
          <Button
            label="Open a second modal"
            onPress={() => setSecond(true)}
            testID="open-second"
          />
        </Card>
      </Modal>
      <Modal
        {...common('stack')}
        animationIn="zoomIn"
        animationOut="zoomOut"
        isVisible={open === 'stack' && second}
        onBackButtonPress={() => setSecond(false)}
        onBackdropPress={() => setSecond(false)}
        stackable
        style={styles.second}
      >
        <Card title="Second modal" onClose={() => setSecond(false)}>
          <Text style={ui.text}>Both modals are shown at once.</Text>
        </Card>
      </Modal>

      <Modal
        {...common('backdrop')}
        backdropOpacity={0.9}
        customBackdrop={
          <Pressable
            accessibilityLabel="Close"
            accessibilityRole="button"
            onPress={onClose}
            style={styles.customBackdrop}
            testID="custom-backdrop"
          />
        }
      >
        <Card title="Custom backdrop" onClose={onClose}>
          <Text style={ui.text}>
            The backdrop is your own element. It fades to backdropOpacity.
          </Text>
        </Card>
      </Modal>

      <Modal {...common('inPlace')} coverScreen={false} backdropOpacity={0.4}>
        <Card title="Rendered in place" onClose={onClose}>
          <Text style={ui.text}>No native modal is involved.</Text>
        </Card>
      </Modal>

      <Modal
        {...common('sheet')}
        style={styles.bottom}
        swipeDirection="down"
        onSwipeComplete={onClose}
      >
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={ui.cardTitle}>Bottom sheet</Text>
          <Text style={ui.text}>Swipe down, or let go to snap back.</Text>
          <Button label="Close" onPress={onClose} testID="close" />
        </View>
      </Modal>

      <Modal
        {...common('scroll')}
        style={styles.bottom}
        swipeDirection="down"
        onSwipeComplete={onClose}
        propagateSwipe
        scrollTo={(position) => scrollView.current?.scrollTo(position)}
        scrollOffset={scrollOffset}
        scrollOffsetMax={400}
      >
        <View style={[styles.sheet, styles.scrollSheet]}>
          <View style={styles.handle} />
          <ScrollView
            ref={scrollView}
            scrollEventThrottle={16}
            onScroll={(event) =>
              setScrollOffset(event.nativeEvent.contentOffset.y)
            }
          >
            {Array.from({ length: 20 }, (_, index) => (
              <Text key={index} style={styles.item}>
                Item {index + 1}
              </Text>
            ))}
          </ScrollView>
          <Button label="Close" onPress={onClose} testID="close" />
        </View>
      </Modal>

      <Modal
        {...common('sides')}
        swipeDirection={['up', 'down', 'left', 'right']}
        onSwipeComplete={onClose}
        animationIn="slideInLeft"
        animationOut="slideOutRight"
      >
        <Card title="Swipe me away" onClose={onClose}>
          <Text style={ui.text}>It leaves the way you swipe it.</Text>
        </Card>
      </Modal>

      <Modal {...common('keyboard')} avoidKeyboard style={styles.bottom}>
        <View style={styles.sheet}>
          <Text style={ui.cardTitle}>Keyboard</Text>
          <TextInput
            placeholder="Type here"
            placeholderTextColor={colors.muted}
            style={styles.input}
            testID="input"
          />
          <Button label="Close" onPress={onClose} testID="close" />
        </View>
      </Modal>

      <Modal {...common('fade')} animationIn="fadeIn" animationOut="fadeOut">
        <Card title="Fade" onClose={onClose} />
      </Modal>

      <Modal {...common('zoom')} animationIn="zoomIn" animationOut="zoomOut">
        <Card title="Zoom" onClose={onClose} />
      </Modal>

      <Modal
        {...common('bounce')}
        animationIn="bounceIn"
        animationOut="bounceOut"
        {...timing(600, 400)}
      >
        <Card title="Bounce" onClose={onClose} />
      </Modal>

      <Modal
        {...common('flip')}
        animationIn="flipInX"
        animationOut="flipOutX"
        {...timing(700, 500)}
      >
        <Card title="Flip" onClose={onClose} />
      </Modal>

      <Modal
        {...common('lightSpeed')}
        animationIn="lightSpeedIn"
        animationOut="lightSpeedOut"
        {...timing(600)}
      >
        <Card title="Light speed" onClose={onClose} />
      </Modal>

      <Modal
        {...common('zoomSide')}
        animationIn="zoomInDown"
        animationOut="zoomOutUp"
        {...timing(700, 700)}
      >
        <Card title="Zoom from a side" onClose={onClose} />
      </Modal>

      <Modal
        {...common('custom')}
        animationIn={{
          from: { opacity: 0, rotate: '-20deg', scale: 0.6, translateY: 200 },
          0.7: { rotate: '4deg', scale: 1.05 },
          to: { opacity: 1, rotate: '0deg', scale: 1, translateY: 0 },
        }}
        animationOut={{
          from: { opacity: 1, rotate: '0deg', scale: 1 },
          to: { opacity: 0, rotate: '20deg', scale: 0.6 },
        }}
        {...timing(500)}
      >
        <Card title="Custom keyframes" onClose={onClose} />
      </Modal>

      <Modal
        {...common('color')}
        style={styles.color}
        animationIn={{
          from: {
            opacity: 0,
            backgroundColor: colors.accent,
            borderRadius: 80,
          },
          to: { opacity: 1, backgroundColor: '#f3f4f8', borderRadius: 16 },
        }}
        animationOut={{
          from: { opacity: 1, backgroundColor: '#f3f4f8', borderRadius: 16 },
          to: { opacity: 0, backgroundColor: colors.danger, borderRadius: 80 },
        }}
        {...timing(600, 600)}
      >
        <Card title="Color and radius" onClose={onClose} />
      </Modal>

      <Modal
        {...common('layout')}
        style={styles.layout}
        animationIn={{
          from: { opacity: 0, height: 0 },
          to: { opacity: 1, height: 260 },
          easing: 'ease-out-back',
        }}
        animationOut={{
          from: { opacity: 1, height: 260 },
          to: { opacity: 0, height: 0 },
        }}
        {...timing(600)}
      >
        <Card title="Height animation" onClose={onClose} />
      </Modal>

      <CoreModal
        animationType="slide"
        onRequestClose={onClose}
        transparent
        visible={open === 'core'}
      >
        <View style={styles.core}>
          <Card title="React Native Modal" onClose={onClose} />
        </View>
      </CoreModal>

      <Modal {...common('defaultJS')} useNativeDriver={false}>
        <Card title="Default modal, JS driver" onClose={onClose} />
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // Narrower than the first modal, which stays visible around it.
  second: {
    margin: 48,
  },
  // One white card, and the name of the animation as large as it fits.
  reel: {
    backgroundColor: colors.surface,
    borderRadius: 32,
    paddingHorizontal: 24,
    paddingVertical: 40,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  reelName: {
    fontSize: 56,
    fontWeight: '900',
    letterSpacing: -1.5,
    color: colors.text,
  },
  reelOut: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.secondary,
    marginTop: 6,
  },
  bottom: {
    justifyContent: 'flex-end',
    margin: 0,
  },
  sheet: {
    backgroundColor: colors.surface,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 36,
  },
  scrollSheet: {
    maxHeight: 420,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#c9cdd3',
    marginBottom: 12,
  },
  item: {
    fontSize: 15,
    color: colors.secondary,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  input: {
    borderWidth: 1,
    borderColor: '#c9cdd3',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    marginTop: 12,
  },
  customBackdrop: {
    flex: 1,
    backgroundColor: colors.accent,
  },
  color: {
    flex: 0,
    flexBasis: 'auto',
    marginTop: 200,
    padding: 24,
  },
  layout: {
    // On web, `flex: 0` alone gives a flex basis of 0, which beats `height`.
    flex: 0,
    flexBasis: 'auto',
    marginTop: 160,
    overflow: 'hidden',
  },
  core: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
});
