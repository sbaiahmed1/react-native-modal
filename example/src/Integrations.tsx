// The modal next to two libraries that most apps have: the native stack of
// react-native-screens, through React Navigation, and
// react-native-gesture-handler.
import { createContext, use, useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BackHandler,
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
import {
  NavigationContainer,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Modal from '@sbaiahmed1/react-native-modal';

import { Button, Row, Section, SwitchRow, colors, styles as ui } from './ui';

type Routes = {
  Home: undefined;
  Pushed: undefined;
  ModalScreen: undefined;
  FormSheet: undefined;
};

type Navigation = NativeStackNavigationProp<Routes>;

const Stack = createNativeStackNavigator<Routes>();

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
  onExit: () => void;
}>({
  settings: { stackable: true, gestureRoot: true, swipe: false },
  toggle: () => {},
  onExit: () => {},
});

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

function HomeScreen() {
  const navigation = useNavigation<Navigation>();
  const { settings, toggle, onExit } = use(SettingsContext);
  const [first, setFirst] = useState(false);
  const [second, setSecond] = useState(false);

  // The Android back button leaves this page, not the app.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') {
        return;
      }
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          onExit();
          return true;
        }
      );
      return () => subscription.remove();
    }, [onExit])
  );

  const open = (id: string) => {
    if (id === 'nav-modal') {
      setFirst(true);
    } else if (id === 'nav-push') {
      navigation.navigate('Pushed');
    } else if (id === 'nav-modal-screen') {
      navigation.navigate('ModalScreen');
    } else {
      navigation.navigate('FormSheet');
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
          onPress={() => navigation.navigate('Pushed')}
          quiet
          testID="home-push"
        />
        <Button
          label="Close, and push a screen"
          onPress={() => {
            setFirst(false);
            navigation.navigate('Pushed');
          }}
          quiet
          testID="home-close-push"
        />
        <Button
          label="Open a modal screen"
          onPress={() => navigation.navigate('ModalScreen')}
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

/** A screen of the stack that only has a modal of its own. */
function OtherScreen({ name, note }: { name: string; note: string }) {
  const navigation = useNavigation<Navigation>();
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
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
          onPress={() => navigation.goBack()}
          quiet
          testID={`${name}-back`}
        />
      </ScrollView>
      <ScreenModal
        isVisible={visible}
        name={name}
        onClose={() => setVisible(false)}
        title="The modal of this screen"
      />
    </View>
  );
}

const PushedScreen = () => (
  <OtherScreen
    name="pushed"
    note="A stackable modal belongs to its screen. A modal that is open when its screen leaves goes with it, and it is back when the screen is."
  />
);

const ModalScreen = () => (
  <OtherScreen
    name="modal-screen"
    note="This screen is a native modal. A stackable modal opens over it."
  />
);

const FormSheetScreen = () => (
  <OtherScreen
    name="form"
    note="This screen is a native form sheet. A stackable modal opens over it."
  />
);

function ExitButton() {
  const { onExit } = use(SettingsContext);
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={12}
      onPress={onExit}
      testID="nav-exit"
    >
      <Text style={styles.exit}>Demos</Text>
    </Pressable>
  );
}

const exitButton = () => <ExitButton />;

export function Integrations({ onExit }: { onExit: () => void }) {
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
      onExit,
    }),
    [settings, onExit]
  );
  return (
    <SettingsContext value={context}>
      <GestureHandlerRootView style={styles.root}>
        <NavigationContainer>
          <Stack.Navigator
            screenOptions={{
              contentStyle: { backgroundColor: colors.background },
              headerTintColor: colors.accent,
              headerTitleStyle: { color: colors.text },
            }}
          >
            <Stack.Screen
              component={HomeScreen}
              name="Home"
              options={{
                title: 'Navigation and gestures',
                headerLeft: exitButton,
              }}
            />
            <Stack.Screen
              component={PushedScreen}
              name="Pushed"
              options={{ title: 'Pushed screen' }}
            />
            <Stack.Screen
              component={ModalScreen}
              name="ModalScreen"
              options={{ title: 'Modal screen', presentation: 'modal' }}
            />
            <Stack.Screen
              component={FormSheetScreen}
              name="FormSheet"
              options={{ title: 'Form sheet', presentation: 'formSheet' }}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </GestureHandlerRootView>
    </SettingsContext>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  screen: {
    flex: 1,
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
  // The root view of gesture handler takes the size of the card.
  gestureRoot: {
    flex: 0,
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
