import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { Card } from './card';
import { InfoButton, useInfo } from './info';
import { ThemedText } from './themed-text';

type SectionProps = {
  title: string;
  /** An explanation behind an ⓘ next to the title. */
  info?: string;
  action?: ReactNode;
  /** Optional hairline separators between direct children inside the card. */
  dividers?: 'none' | 'full' | 'inset';
  /** Optional summary row below a full-width divider at the bottom of the card. */
  footer?: ReactNode;
  children: ReactNode;
};

/** A titled card, the building block of the Overview and detail screens. */
export function Section({ title, info, action, dividers = 'none', footer, children }: SectionProps) {
  const theme = useTheme();
  const { open, toggle } = useInfo();
  const items = dividers === 'none' ? null : Children.toArray(children);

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
      <Card style={dividers !== 'none' ? styles.dividedCard : undefined}>
        {items
          ? items.map((child, index) => (
              <Fragment key={index}>
                {index > 0 && (
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: theme.borderSubtle },
                      dividers === 'inset' && styles.insetDivider,
                    ]}
                  />
                )}
                {child}
              </Fragment>
            ))
          : children}
        {footer && (
          <>
            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />
            {footer}
          </>
        )}
      </Card>
    </View>
  );
}

/** A label and its value on one line, inside a section. */
export function InfoRow({
  label,
  value,
  valueColor,
  valueBold = false,
}: {
  label: string;
  value: string;
  valueColor?: ThemeColor;
  valueBold?: boolean;
}) {
  return (
    <View style={styles.infoRow}>
      <ThemedText themeColor="textSecondary" style={styles.label}>
        {label}
      </ThemedText>
      <ThemedText type={valueBold ? 'smallBold' : 'default'} themeColor={valueColor} style={styles.value}>
        {value}
      </ThemedText>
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
  dividedCard: {
    gap: 0,
    paddingVertical: Spacing.two,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  insetDivider: {
    marginLeft: 52,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  label: {
    flexShrink: 1,
  },
  value: {
    flexShrink: 0,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
