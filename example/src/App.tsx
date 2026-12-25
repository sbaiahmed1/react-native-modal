import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Ref } from 'react';
import {
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ANIMATION_NAMES,
  setNativeEngine,
} from '@sbaiahmed1/react-native-modal';

import { BENCHMARKED, Demos, REEL, SECTIONS } from './Demos';
import { Integrations } from './Integrations';
import type { DemoId, PlaygroundSettings } from './Demos';
import { useBenchmark, useBusyThread } from './benchmark';
import { Button, Chips, Row, Section, SwitchRow, colors } from './ui';

// The native code of the library is only in a development build. In Expo Go
// and on the web the modal animates and swipes in JavaScript.
const hasNativeCode = NativeModules.SbaiahmedModal != null;

// The attention animations, such as "tada", work in both directions.
const IN_NAMES = ANIMATION_NAMES.filter((name) => !name.includes('Out'));
const OUT_NAMES = ANIMATION_NAMES.filter((name) => !name.includes('In'));
const DURATIONS = [300, 600, 1000] as const;

type LifecycleLogHandle = { record: (event: string) => void };

// The log keeps its own state, so that a lifecycle event does not render
// the whole screen again.
function LifecycleLog({ ref }: { ref: Ref<LifecycleLogHandle> }) {
  const [entries, setEntries] = useState<string[]>([]);
  useImperativeHandle(ref, () => ({
    record: (event) => setEntries((previous) => [...previous.slice(-5), event]),
  }));
  return (
    <View style={styles.log}>
      <Text style={styles.logLabel}>Lifecycle</Text>
      <Text style={styles.logText} testID="log">
        {entries.length
          ? entries.join(' → ')
          : 'Open a modal to see its lifecycle'}
      </Text>
    </View>
  );
}

export default function App() {
  const [open, setOpen] = useState<DemoId | null>(null);
  const [slow, setSlow] = useState(false);
  const [benchmarking, setBenchmarking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [native, setNative] = useState(hasNativeCode);
  const [freeze, setFreeze] = useState(false);
  const [stackable, setStackable] = useState(false);
  // The page with a native stack and gestures, shown in place of this one.
  const [integrations, setIntegrations] = useState(false);
  const [playground, setPlayground] = useState<PlaygroundSettings>({
    animationIn: 'bounceInUp',
    animationOut: 'zoomOutDown',
    duration: 600,
  });
  const [reelStep, setReelStep] = useState(0);
  const log = useRef<LifecycleLogHandle>(null);

  // Plays the animations of the showreel one after the other.
  const playReel = () => {
    REEL.forEach((_, index) => {
      setTimeout(() => {
        setReelStep(index);
        setOpen('reel');
      }, index * 2400);
      setTimeout(() => setOpen(null), index * 2400 + 1700);
    });
  };

  useBusyThread(busy);
  const benchmark = useBenchmark<DemoId>(setOpen);
  const runBenchmark = benchmark.run;

  const close = useCallback(() => setOpen(null), []);
  const record = useCallback((event: string) => log.current?.record(event), []);
  const openDemo = useMemo<(id: DemoId) => void>(
    () => (benchmarking ? runBenchmark : setOpen),
    // `runBenchmark` only uses state setters, which never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [benchmarking]
  );

  const leaveIntegrations = useCallback(() => setIntegrations(false), []);

  return (
    <View style={styles.root}>
      {/* The page stays mounted under the other one, to keep its place. */}
      <View style={[styles.screen, integrations && styles.hidden]}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.heading}>
            react-native-modal
          </Text>
          <Text style={styles.subtitle}>
            An animated modal with {ANIMATION_NAMES.length} animations, swipes
            and keyboard avoidance.
          </Text>
          <LifecycleLog ref={log} />

          <Section
            title="Playground"
            note="Pick any animation for each direction."
          >
            <Chips
              label="In"
              onSelect={(animationIn) =>
                setPlayground((settings) => ({ ...settings, animationIn }))
              }
              selected={playground.animationIn}
              testID="in"
              values={IN_NAMES}
            />
            <Chips
              label="Out"
              onSelect={(animationOut) =>
                setPlayground((settings) => ({ ...settings, animationOut }))
              }
              selected={playground.animationOut}
              testID="out"
              values={OUT_NAMES}
            />
            <Chips
              label="Duration in ms"
              onSelect={(duration) =>
                setPlayground((settings) => ({ ...settings, duration }))
              }
              selected={playground.duration}
              testID="duration"
              values={DURATIONS}
            />
            <View style={styles.inset}>
              <Button
                label="Show the modal"
                onPress={() => openDemo('playground')}
                testID="open-playground"
              />
              <Button
                label="Play the showreel"
                onPress={playReel}
                quiet
                testID="reel"
              />
            </View>
          </Section>

          {SECTIONS.map(({ title, note, demos }) => (
            <Section key={title} note={note} title={title}>
              {demos.map((demo, index) => (
                <Row
                  key={demo.id}
                  first={index === 0}
                  id={demo.id}
                  note={demo.note}
                  onPress={openDemo as (id: string) => void}
                  title={demo.title}
                />
              ))}
            </Section>
          ))}

          <Section
            title="With other libraries"
            note="The modal next to navigation and gestures."
          >
            <Row
              first
              id="integrations"
              note="react-native-screens and react-native-gesture-handler"
              onPress={() => setIntegrations(true)}
              title="Navigation and gestures"
            />
          </Section>

          <Section
            title="Developer tools"
            note="For looking at an animation frame by frame, and for measuring."
          >
            <SwitchRow
              first
              note="Every animation takes ten times longer"
              onValueChange={setSlow}
              testID="slow"
              title="Slow motion"
              value={slow}
            />
            <SwitchRow
              note="A row then opens and closes its modal ten times"
              onValueChange={setBenchmarking}
              testID="benchmark"
              title="Benchmark mode"
              value={benchmarking}
            />
            <SwitchRow
              note="Blocks the JS thread 60% of the time"
              onValueChange={setBusy}
              testID="busy"
              title="Busy JS thread"
              value={busy}
            />
            <SwitchRow
              note={
                hasNativeCode
                  ? 'Native code animates the modal and follows swipes'
                  : 'Not in this build: it needs a development build'
              }
              onValueChange={(value) => {
                setNativeEngine(value);
                setNative(value && hasNativeCode);
              }}
              testID="native-engine"
              title="Native engine"
              value={native}
            />
            <SwitchRow
              note={
                hasNativeCode
                  ? 'Shows every modal in a layer of the library, not in a native modal window'
                  : 'Not in this build: it needs a development build'
              }
              onValueChange={setStackable}
              testID="stackable"
              title="Stackable"
              value={stackable}
            />
            <SwitchRow
              note="Blocks the JS thread for 4 s when a modal opens or is swiped"
              onValueChange={setFreeze}
              testID="freeze"
              title="Freeze JS"
              value={freeze}
            />
            <View style={styles.inset}>
              <Button
                label="Run all benchmarks"
                onPress={() => benchmark.runAll(BENCHMARKED)}
                quiet
                testID="benchmark-all"
              />
              <Button
                label="Stress: toggle 6 times fast"
                onPress={() => {
                  [0, 60, 120, 180, 240, 300].forEach((delay, index) =>
                    setTimeout(
                      () => setOpen(index % 2 === 0 ? 'default' : null),
                      delay
                    )
                  );
                }}
                quiet
                testID="stress"
              />
              {benchmark.result ? (
                <Text style={styles.result} testID="result">
                  {benchmark.result}
                </Text>
              ) : null}
            </View>
          </Section>
        </ScrollView>

        <Demos
          onClose={close}
          freeze={freeze}
          stackable={stackable}
          onLifecycle={record}
          open={open}
          playground={playground}
          reel={REEL[reelStep]!}
          slow={slow}
        />
      </View>
      {integrations ? <Integrations onExit={leaveIntegrations} /> : null}
    </View>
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
  hidden: {
    display: 'none',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'web' ? 32 : 72,
    paddingBottom: 56,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.text,
    paddingHorizontal: 4,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondary,
    paddingHorizontal: 4,
    marginTop: 6,
  },
  log: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 20,
  },
  logLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  logText: {
    fontSize: 14,
    color: colors.text,
    marginTop: 4,
  },
  inset: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  result: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.secondary,
    marginTop: 14,
  },
});
