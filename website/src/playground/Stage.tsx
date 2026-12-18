import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Modal from '../../../src';
import type { ModalProps } from '../../../src';

/** What the playground lets you change. */
export interface Settings {
  animationIn: NonNullable<ModalProps['animationIn']>;
  animationOut: NonNullable<ModalProps['animationOut']>;
  duration: number;
  position: 'center' | 'bottom';
  backdropOpacity: number;
  swipe: boolean;
}

interface Props {
  settings: Settings;
  visible: boolean;
  onShow: () => void;
  onHide: () => void;
  /** Hides the button of the screen, when the page has its own. */
  hideButton?: boolean;
  /** What the card says under its title. */
  children?: ReactNode;
}

/**
 * A small screen with the real modal in it. `coverScreen` is off, so the
 * modal stays inside the frame.
 */
export function Stage({ settings, visible, onShow, onHide, hideButton = false, children }: Props) {
  const bottom = settings.position === 'bottom';
  // The modal sizes its margin and its slides from the window. Here the
  // screen is a frame on a page, so the modal gets the size of the frame.
  const [size, setSize] = useState({ width: 0, height: 0 });
  return (
    <View
      style={styles.screen}
      onLayout={({ nativeEvent }) => setSize({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })}
    >
      <View style={styles.lines}>
        <View style={[styles.line, styles.lineShort]} />
        <View style={styles.line} />
        <View style={styles.line} />
        <View style={[styles.line, styles.lineMid]} />
      </View>
      {hideButton ? null : (
        <Pressable accessibilityRole="button" onPress={onShow} style={styles.show} testID="stage-show">
          <Text style={styles.showLabel}>Show the modal</Text>
        </Pressable>
      )}

      <Modal
        isVisible={visible}
        coverScreen={false}
        deviceWidth={size.width || undefined}
        deviceHeight={size.height || undefined}
        animationIn={settings.animationIn}
        animationOut={settings.animationOut}
        animationInTiming={settings.duration}
        animationOutTiming={settings.duration}
        backdropOpacity={settings.backdropOpacity}
        backdropColor="#0b0a26"
        backdropTestID="stage-backdrop"
        backdropAccessibilityLabel="Close"
        onBackdropPress={onHide}
        swipeDirection={settings.swipe ? (bottom ? 'down' : ['up', 'down', 'left', 'right']) : undefined}
        onSwipeComplete={onHide}
        style={bottom ? styles.bottom : undefined}
      >
        <View style={[styles.card, bottom && styles.sheet]} testID="stage-card">
          {bottom ? <View style={styles.handle} /> : null}
          <Text style={styles.cardTitle}>{String(settings.animationIn)}</Text>
          {children}
          <Pressable accessibilityRole="button" onPress={onHide} style={styles.close} testID="stage-close">
            <Text style={styles.closeLabel}>Close</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // The frame around the screen is a plain block, so the height is set here.
  screen: { height: '100%', backgroundColor: '#f2f1f8', justifyContent: 'flex-end', padding: 18 },
  lines: { position: 'absolute', left: 18, right: 18, top: 28, gap: 12 },
  line: { height: 12, borderRadius: 6, backgroundColor: '#dcd9ea' },
  lineShort: { width: '42%', height: 18, backgroundColor: '#c4bfdc' },
  lineMid: { width: '68%' },
  show: { backgroundColor: '#14122b', borderRadius: 16, paddingVertical: 15, alignItems: 'center' },
  showLabel: { color: 'white', fontSize: 15, fontWeight: '600' },
  bottom: { justifyContent: 'flex-end', margin: 0 },
  card: { backgroundColor: 'white', borderRadius: 24, padding: 20 },
  sheet: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 26 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#c9c6da', marginBottom: 14 },
  cardTitle: { fontSize: 22, fontWeight: '800', color: '#14122b', letterSpacing: -0.4 },
  close: { marginTop: 16, backgroundColor: '#f2f1f8', borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  closeLabel: { color: '#14122b', fontSize: 15, fontWeight: '600' },
});
