import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';

import { Icon } from './icon';
import { PressableScale } from './pressable-scale';
import { ThemedText } from './themed-text';

/**
 * A small ⓘ button that shows or hides an explanation, for text that helps the first time but is
 * noise once you know it. The text opens inline, under the label it belongs to, rather than in a
 * dialog: most forms are modals, and iOS can't present the app's dialog over one.
 */
export function InfoButton({ topic, open, onPress }: { topic: string; open: boolean; onPress: () => void }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`About ${topic}`}
      accessibilityState={{ expanded: open }}
      hitSlop={10}
      pressedScale={0.9}
      onPress={onPress}>
      <Icon name={{ ios: open ? 'info.circle.fill' : 'info.circle', android: 'info' }} size={16} color="tint" />
    </PressableScale>
  );
}

/** Whether an `InfoButton`'s explanation is showing. */
export function useInfo() {
  const [open, setOpen] = useState(false);
  return { open, toggle: () => setOpen((value) => !value) };
}

/** A label followed by an `InfoButton` when there's an explanation, and the explanation once opened. */
export function LabelWithInfo({
  label,
  info,
  children,
}: {
  /** What the button is about, for screen readers. */
  label: string;
  info?: string;
  /** The label as it's drawn. */
  children: ReactNode;
}) {
  const { open, toggle } = useInfo();
  if (!info) return <>{children}</>;
  return (
    <View style={styles.block}>
      <View style={styles.row}>
        {children}
        <InfoButton topic={label} open={open} onPress={toggle} />
      </View>
      {open && (
        <ThemedText type="small" themeColor="textSecondary">
          {info}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
