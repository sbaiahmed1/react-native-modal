import { memo } from 'react';
import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

export const colors = {
  background: '#f2f3f7',
  surface: '#ffffff',
  text: '#14161a',
  secondary: '#5b616b',
  muted: '#8a8f98',
  border: '#e1e4e8',
  accent: '#2f5bea',
  accentSoft: '#e8edfd',
  danger: '#ea2f5b',
};

export function Button({
  label,
  onPress,
  testID,
  quiet = false,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  /** A secondary action, drawn without a filled background. */
  quiet?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        quiet && styles.quietButton,
        pressed && styles.pressed,
      ]}
      testID={testID}
    >
      <Text style={[styles.buttonLabel, quiet && styles.quietButtonLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The white card that most demos show. */
export function Card({
  title,
  children,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  onClose: () => void;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
      <Button label="Close" onPress={onClose} testID="close" />
    </View>
  );
}

export function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {note ? <Text style={styles.sectionNote}>{note}</Text> : null}
      <View style={styles.group}>{children}</View>
    </View>
  );
}

/** A row of a section that opens something. */
export const Row = memo(function DemoRow({
  id,
  title,
  note,
  onPress,
  first,
}: {
  id: string;
  title: string;
  note: string;
  onPress: (id: string) => void;
  first: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onPress(id)}
      style={({ pressed }) => [
        styles.row,
        !first && styles.rowBorder,
        pressed && styles.pressed,
      ]}
      testID={`open-${id}`}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowNote}>{note}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
});

export function SwitchRow({
  title,
  note,
  value,
  onValueChange,
  testID,
  first = false,
}: {
  title: string;
  note: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  testID: string;
  first?: boolean;
}) {
  return (
    <View style={[styles.row, !first && styles.rowBorder]}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowNote}>{note}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        onValueChange={onValueChange}
        testID={testID}
        trackColor={{ true: colors.accent }}
        value={value}
      />
    </View>
  );
}

/** A horizontal list of choices, one of which is selected. */
export function Chips<Value extends string | number>({
  label,
  values,
  selected,
  onSelect,
  testID,
}: {
  label: string;
  values: readonly Value[];
  selected: Value;
  onSelect: (value: Value) => void;
  testID: string;
}) {
  return (
    <View style={styles.chips}>
      <Text style={styles.chipsLabel}>
        {label}: <Text style={styles.chipsValue}>{selected}</Text>
      </Text>
      <ScrollView
        horizontal
        contentContainerStyle={styles.chipsList}
        showsHorizontalScrollIndicator={false}
        testID={testID}
      >
        {values.map((value) => {
          const active = value === selected;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(value)}
              style={[styles.chip, active && styles.chipActive]}
              testID={`${testID}-${value}`}
            >
              <Text
                style={[styles.chipLabel, active && styles.chipLabelActive]}
              >
                {value}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export const styles = StyleSheet.create({
  pressed: {
    opacity: 0.6,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginTop: 14,
  },
  quietButton: {
    backgroundColor: colors.accentSoft,
  },
  buttonLabel: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
  quietButtonLabel: {
    color: colors.accent,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 20,
    // Keeps the card readable on a tablet or a desktop browser.
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  text: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondary,
    marginTop: 8,
  },
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
    paddingHorizontal: 4,
  },
  sectionNote: {
    fontSize: 13,
    color: colors.secondary,
    paddingHorizontal: 4,
    marginTop: 4,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginTop: 10,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowText: {
    flex: 1,
    paddingRight: 12,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  rowNote: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 2,
  },
  chevron: {
    fontSize: 22,
    color: colors.muted,
  },
  chips: {
    paddingTop: 14,
  },
  chipsLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondary,
    paddingHorizontal: 16,
  },
  chipsValue: {
    color: colors.accent,
  },
  chipsList: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.background,
  },
  chipActive: {
    backgroundColor: colors.accent,
  },
  chipLabel: {
    fontSize: 14,
    color: colors.text,
  },
  chipLabelActive: {
    color: 'white',
    fontWeight: '600',
  },
});
