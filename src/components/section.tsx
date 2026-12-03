import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';

import { Card } from './card';
import { InfoButton, useInfo } from './info';
import { ThemedText } from './themed-text';

type SectionProps = {
  title: string;
  /** An explanation behind an ⓘ next to the title. */
  info?: string;
  action?: ReactNode;
  children: ReactNode;
};

/** A titled card, the building block of the Overview and detail screens. */
export function Section({ title, info, action, children }: SectionProps) {
  const { open, toggle } = useInfo();
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.title}>
          <ThemedText type="eyebrow" themeColor="textSecondary">
            {title}
          </ThemedText>
          {info && <InfoButton topic={title} open={open} onPress={toggle} />}
        </View>
        {action}
      </View>
      {info && open && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.info}>
          {info}
        </ThemedText>
      )}
      <Card>{children}</Card>
    </View>
  );
}

/** A label and its value on one line, inside a section. */
export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <ThemedText themeColor="textSecondary">{label}</ThemedText>
      <ThemedText style={styles.value}>{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.one,
    minHeight: 24,
  },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    flexShrink: 1,
  },
  info: {
    paddingHorizontal: Spacing.one,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingVertical: Spacing.one,
  },
  value: {
    flexShrink: 1,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
