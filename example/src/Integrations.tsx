// The modal next to two libraries that most apps have: the native stack of
// react-native-screens, through Expo Router, and
// react-native-gesture-handler. The routes of the page are in
// src/app/navigation: this file has what they show.
import { createContext, use, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  Pressable as GesturePressable,
  ScrollView as GestureScrollView,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import Modal from '@sbaiahmed1/react-native-modal';
import { useRouter } from 'expo-router';

import { Button, Row, Section, SwitchRow, colors, styles as ui } from './ui';

// The screens of the page, as Expo Router names them.
const ROUTES = {
  demos: '/',
  home: '/navigation',
  pushed: '/navigation/pushed',
  modalScreen: '/navigation/modal-screen',
  formSheet: '/navigation/form-sheet',
} as const;

// Goes back one screen. A screen that a link opened directly can have
// nothing under it: it is then replaced by the screen it would go back to.
const goBack = (
  router: ReturnType<typeof useRouter>,
  fallback: (typeof ROUTES)['demos' | 'home']
) => {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
};

// The native code of the library is only in a development build.
const hasNativeCode = NativeModules.SbaiahmedModal != null;

type Settings = {
  /** Shows the modals in a layer of the library. */
  stackable: boolean;
  /** Wraps the content of a modal in a root view of gesture handler. */
  gestureRoot: boolean;
  /** Makes each modal a sheet that a swipe down closes. */
  swipe: boolean;
};

const SettingsContext = createContext<{
  settings: Settings;
  toggle: (name: keyof Settings) => void;
}>({
  settings: { stackable: true, gestureRoot: true, swipe: false },
  toggle: () => {},
});

/** Holds the settings of the page for every screen of it. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>({
    stackable: true,
    gestureRoot: true,
    swipe: false,
  });
  const context = useMemo(
    () => ({
      settings,
      toggle: (name: keyof Settings) =>
        setSettings((value) => ({ ...value, [name]: !value[name] })),
    }),
    [settings]
  );
  return <SettingsContext value={context}>{children}</SettingsContext>;
}

const KNOB = 56;
const KNOB_MARGIN = 4;

/** A knob that follows a pan of gesture handler, and goes back on release. */
function DragTrack({ name }: { name: string }) {
  const [width, setWidth] = useState(0);
  const [offset, setOffset] = useState(0);
  const [drags, setDrags] = useState(0);
  const pan = usePanGesture({
    onUpdate: (event) => {
      // The knob stops at the end of the track, with its margin.
      const max = Math.max(width - KNOB - 2 * KNOB_MARGIN, 0);
      setOffset(Math.min(Math.max(event.translationX, 0), max));
    },
    onDeactivate: () => {
      setOffset(0);
      setDrags((value) => value + 1);
    },
  });
  return (
    <View>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={styles.track}
      >
        <GestureDetector gesture={pan}>
          <View
            collapsable={false}
            style={[styles.knob, { transform: [{ translateX: offset }] }]}
            testID={`${name}-pan`}
          >
            <Text style={styles.knobLabel}>Drag</Text>
          </View>
        </GestureDetector>
      </View>
      <Text style={styles.caption} testID={`${name}-pan-count`}>
        {`Dragged ${drags} ${drags === 1 ? 'time' : 'times'}`}
      </Text>
    </View>
  );
}

/** A pill that counts the taps that gesture handler recognizes. */
function TapPill({ name }: { name: string }) {
  const [taps, setTaps] = useState(0);
  const tap = useTapGesture({
    onActivate: () => setTaps((value) => value + 1),
  });
  return (
    <GestureDetector gesture={tap}>
      <View collapsable={false} style={styles.pill} testID={`${name}-tap`}>
        <Text style={styles.pillLabel}>{`Tap gesture: ${taps}`}</Text>
      </View>
    </GestureDetector>
  );
}

/** What the screen tries of gesture handler inside a modal. */
function Gestures({ name }: { name: string }) {
  const [presses, setPresses] = useState(0);
  return (
    <View style={styles.gestures}>
      <DragTrack name={name} />
      <View style={styles.pills}>
        <TapPill name={name} />
        <GesturePressable
          accessibilityRole="button"
          onPress={() => setPresses((value) => value + 1)}
          style={styles.pill}
          testID={`${name}-press`}
        >
          <Text style={styles.pillLabel}>{`Pressable: ${presses}`}</Text>
        </GesturePressable>
      </View>
      <GestureScrollView style={styles.list} testID={`${name}-list`}>
        {Array.from({ length: 8 }, (_, index) => (
          <Text
            key={index}
            style={[styles.listRow, index > 0 && styles.listRowBorder]}
          >
            {`Scrollable row ${index + 1}`}
          </Text>
        ))}
      </GestureScrollView>
    </View>
  );
}

/** A modal of the screen that renders it, with the settings of the page. */
function ScreenModal({
  name,
  title,
  isVisible,
  onClose,
  children,
}: {
  name: string;
  title: string;
  isVisible: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { settings } = use(SettingsContext);
  const card = (
    <View style={[ui.card, settings.swipe && styles.sheetCard]}>
      {settings.swipe ? <View style={styles.handle} /> : null}
      <Text style={ui.cardTitle}>{title}</Text>
      <Text style={ui.text}>
        Everything in the box below is from react-native-gesture-handler.
      </Text>
      <Gestures name={name} />
      {children}
      <Button label="Close" onPress={onClose} testID={`${name}-close`} />
    </View>
  );
  return (
    <Modal
      backdropAccessibilityLabel="Close"
      isVisible={isVisible}
      onBackButtonPress={onClose}
      onBackdropPress={onClose}
      onSwipeComplete={settings.swipe ? onClose : undefined}
      stackable={settings.stackable}
      style={settings.swipe ? styles.sheet : undefined}
      swipeDirection={settings.swipe ? 'down' : undefined}
      testID={`${name}-modal`}
    >
      {settings.gestureRoot ? (
        // Gesture handler needs a root view of its own inside a modal on
        // Android: the root view of the app does not see these touches.
        <GestureHandlerRootView style={styles.gestureRoot}>
          {card}
        </GestureHandlerRootView>
      ) : (
        card
      )}
    </Modal>
  );
}

export function HomeScreen() {
  const router = useRouter();
  const { settings, toggle } = use(SettingsContext);
  const [first, setFirst] = useState(false);
  const [second, setSecond] = useState(false);

  const open = (id: string) => {
    if (id === 'nav-modal') {
      setFirst(true);
    } else if (id === 'nav-push') {
      router.push(ROUTES.pushed);
    } else if (id === 'nav-modal-screen') {
      router.push(ROUTES.modalScreen);
    } else {
      router.push(ROUTES.formSheet);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        <Text style={styles.intro}>
          The modal inside a native stack of react-native-screens, with gestures
          of react-native-gesture-handler in its content.
        </Text>

        <Section title="Settings" note="They apply to every modal of the page.">
          <SwitchRow
            first
            note={
              hasNativeCode
                ? 'Shows each modal in a layer of the library, not in a native modal window. It needs the native engine, which Developer tools on the first page turns on and off'
                : 'Not in this build: it needs a development build'
            }
            onValueChange={() => toggle('stackable')}
            testID="nav-stackable"
            title="Stackable"
            value={settings.stackable}
          />
          <SwitchRow
            note="Wraps the content of a modal in GestureHandlerRootView, which Android needs"
            onValueChange={() => toggle('gestureRoot')}
            testID="nav-gesture-root"
            title="Gesture root in the modal"
            value={settings.gestureRoot}
          />
          <SwitchRow
            note="Makes each modal a sheet that a swipe down closes"
            onValueChange={() => toggle('swipe')}
            testID="nav-swipe"
            title="Swipe to close"
            value={settings.swipe}
          />
        </Section>

        <Section title="Try it">
          <Row
            first
            id="nav-modal"
            note="With gestures in it, and a way to other screens"
            onPress={open}
            title="Open the modal"
          />
          <Row
            first={false}
            id="nav-push"
            note="A screen of the stack with a modal of its own"
            onPress={open}
            title="Push a screen"
          />
          <Row
            first={false}
            id="nav-modal-screen"
            note="A native modal screen, with a modal over it"
            onPress={open}
            title="Open a modal screen"
          />
          <Row
            first={false}
            id="nav-form"
            note="A native form sheet, with a modal over it"
            onPress={open}
            title="Open a form sheet"
          />
        </Section>
      </ScrollView>

      <ScreenModal
        isVisible={first}
        name="home"
        onClose={() => setFirst(false)}
        title="A modal in a native stack"
      >
        <Button
          label="Open a second modal"
          onPress={() => setSecond(true)}
          quiet
          testID="home-second"
        />
        <Button
          label="Push a screen"
          onPress={() => router.push(ROUTES.pushed)}
          quiet
          testID="home-push"
        />
        <Button
          label="Close, and push a screen"
          onPress={() => {
            setFirst(false);
            router.push(ROUTES.pushed);
          }}
          quiet
          testID="home-close-push"
        />
        <Button
          label="Open a modal screen"
          onPress={() => router.push(ROUTES.modalScreen)}
          quiet
          testID="home-modal-screen"
        />
      </ScreenModal>
      <ScreenModal
        isVisible={second}
        name="second"
        onClose={() => setSecond(false)}
        title="A second modal"
      />
    </View>
  );
}

/**
 * A screen of the stack that only has a modal of its own. With `sheet`, it
 * is as tall as what it shows: a form sheet gives its content no height to
 * fill, so a view that fills its parent would have none.
 */
function OtherScreen({
  name,
  note,
  sheet = false,
}: {
  name: string;
  note: string;
  sheet?: boolean;
}) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const body = (
    <>
      <Text style={styles.intro} testID={`${name}-note`}>
        {note}
      </Text>
      <Button
        label="Open the modal of this screen"
        onPress={() => setVisible(true)}
        testID={`${name}-open`}
      />
      <Button
        label="Go back"
        onPress={() => goBack(router, ROUTES.home)}
        quiet
        testID={`${name}-back`}
      />
    </>
  );
  return (
    <View style={sheet ? styles.sheetScreen : styles.screen}>
      {sheet ? (
        <View style={styles.content}>{body}</View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          contentInsetAdjustmentBehavior="automatic"
        >
          {body}
        </ScrollView>
      )}
      <ScreenModal
        isVisible={visible}
        name={name}
        onClose={() => setVisible(false)}
        title="The modal of this screen"
      />
    </View>
  );
}

export const PushedScreen = () => (
  <OtherScreen
    name="pushed"
    note="A stackable modal belongs to its screen. A modal that is open when its screen leaves goes with it, and it is back when the screen is."
  />
);

export const ModalScreen = () => (
  <OtherScreen
    name="modal-screen"
    note="This screen is a native modal. A stackable modal opens over it."
  />
);

export const FormSheetScreen = () => (
  <OtherScreen
    sheet
    name="form"
    note="This screen is a native form sheet. A stackable modal opens over it."
  />
);

// Goes back to the page of the demos, which is under this one in the stack.
function ExitButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={12}
      onPress={() => goBack(router, ROUTES.demos)}
      testID="nav-exit"
    >
      <Text style={styles.exit}>Demos</Text>
    </Pressable>
  );
}

/** The options of the native stack of the page, for its layout. */
export const stackOptions = {
  contentStyle: { backgroundColor: colors.background },
  headerTintColor: colors.accent,
  headerTitleStyle: { color: colors.text },
};

export const exitButton = () => <ExitButton />;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  sheetScreen: {
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 56,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  intro: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondary,
    paddingHorizontal: 4,
  },
  exit: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.accent,
    // The header of Android puts the title right after this button.
    marginRight: Platform.OS === 'android' ? 20 : 0,
  },
  sheet: {
    justifyContent: 'flex-end',
    margin: 0,
  },
  sheetCard: {
    maxWidth: undefined,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingBottom: 32,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 12,
  },
  // The root view of gesture handler takes the size of the card. `flex: 0`
  // says so on a device, but a browser reads it as "no height", and the card
  // then starts at the middle of the window and runs off its bottom.
  gestureRoot: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
  },
  gestures: {
    gap: 10,
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.background,
  },
  track: {
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.accentSoft,
    justifyContent: 'center',
  },
  knob: {
    width: KNOB,
    height: 36,
    marginHorizontal: KNOB_MARGIN,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  knobLabel: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
  caption: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 6,
  },
  pills: {
    flexDirection: 'row',
    gap: 10,
  },
  pill: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  list: {
    height: 88,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  listRow: {
    fontSize: 14,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  listRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
