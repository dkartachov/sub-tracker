import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Spacing, type ThemeColor } from '@/constants/theme';
import { statusOf, type Subscription } from '@/db/subscriptions';
import type { DateKey } from '@/lib/dates';

import { CategoryBadge } from './category-badge';
import { PressableScale } from './pressable-scale';
import { DueNowPill, StatusPill } from './status-pill';
import { ThemedText } from './themed-text';

type SubscriptionRowProps = {
  sub: Subscription;
  /** From `useToday`, so the status moves on at midnight. */
  today: DateKey;
  /** Under the name, e.g. when it next charges. */
  detail: string;
  /** Optional accent color for the detail line (e.g. imminent charges). */
  detailColor?: ThemeColor;
  /** On the right, e.g. the price. */
  amount: string;
  amountDetail?: string;
  /** Marks a charge that may land any day now, beside the name. */
  dueNow?: boolean;
};

/** A subscription in a list, opening its details. */
export function SubscriptionRow({
  sub,
  today,
  detail,
  detailColor = 'textSecondary',
  amount,
  amountDetail,
  dueNow = false,
}: SubscriptionRowProps) {
  const status = statusOf(sub, today);

  return (
    <PressableScale
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: String(sub.id) } })}
      style={[styles.row, status === 'cancelled' && styles.dimmed]}>
      <CategoryBadge category={sub.category} />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <ThemedText type="smallBold" numberOfLines={1} style={styles.name}>
            {sub.name}
          </ThemedText>
          <StatusPill status={status} kind={sub.kind} />
          {dueNow && <DueNowPill />}
        </View>
        <ThemedText type="small" themeColor={detailColor} numberOfLines={1}>
          {detail}
        </ThemedText>
      </View>
      <View style={styles.amount}>
        <ThemedText type="smallBold" style={styles.tabular}>
          {amount}
        </ThemedText>
        {amountDetail && (
          <ThemedText type="small" themeColor="textSecondary">
            {amountDetail}
          </ThemedText>
        )}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoAndHalf,
    paddingVertical: Spacing.twoAndHalf,
  },
  dimmed: {
    opacity: 0.6,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.half,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  name: {
    flexShrink: 1,
  },
  amount: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
