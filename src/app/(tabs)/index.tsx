import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CategoryBadge } from '@/components/category-badge';
import { InfoButton, useInfo } from '@/components/info';
import { PressableScale } from '@/components/pressable-scale';
import { Screen } from '@/components/screen';
import { InfoRow, Section } from '@/components/section';
import { SpendingChart } from '@/components/spending-chart';
import { SubscriptionRow } from '@/components/subscription-row';
import { ThemedText } from '@/components/themed-text';
import { CATEGORY_INFO, type Category } from '@/constants/categories';
import { Radius, Spacing } from '@/constants/theme';
import { useSubscriptions } from '@/db/subscriptions';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatCycle } from '@/lib/billing';
import { formatMoney, useCurrency } from '@/lib/currency';
import {
  addDays,
  daysBetween,
  formatShortDate,
  formatNearDay,
  formatShortDateRange,
  isWithinRange,
  fromDateKey,
  type DateKey,
} from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { getOverview, isBill, monthlySpending, UPCOMING_DAYS } from '@/lib/spending';

/** Upcoming charges beyond this many are left to the Subscriptions tab. */
const UPCOMING_SHOWN = 6;

const EMPTY_CATEGORIES: readonly Category[] = ['streaming', 'music', 'fitness', 'housing'];

type PeriodMode = 'monthly' | 'yearly';

export default function OverviewScreen() {
  const subs = useSubscriptions();
  const currency = useCurrency();
  const today = useToday();
  const theme = useTheme();
  const [periodMode, setPeriodMode] = useState<PeriodMode>('monthly');
  const spentInfo = useInfo();

  if (subs === undefined) return <Screen title="Overview">{null}</Screen>;

  if (subs.length === 0) {
    return (
      <Screen title="Overview">
        <Card style={styles.empty}>
          <View style={styles.emptyIcons}>
            {EMPTY_CATEGORIES.map((category) => (
              <CategoryBadge key={category} category={category} size={44} />
            ))}
          </View>
          <View style={styles.emptyText}>
            <ThemedText type="subtitle" style={styles.centered}>
              Nothing tracked yet
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.centered}>
              Track your subscriptions and bills to see what they cost each month and year.
            </ThemedText>
          </View>
          <View style={styles.emptyActions}>
            <Button
              title="Add a subscription"
              onPress={() => router.push({ pathname: '/subscription/edit', params: { kind: 'subscription' } })}
            />
            <Button
              title="Add a bill"
              variant="secondary"
              onPress={() => router.push({ pathname: '/subscription/edit', params: { kind: 'bill' } })}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  const overview = getOverview(subs, today);
  const money = (minor: number) => formatMoney(minor, currency);
  const { bills } = overview;
  const year = today.slice(0, 4);
  const hasSubscriptions = subs.some((sub) => !isBill(sub));
  const hasBills = subs.some(isBill);
  const upcomingTotal = overview.upcoming.reduce((sum, c) => sum + c.amount, 0);
  const categoryTotal = overview.byCategory.reduce((sum, c) => sum + c.monthly, 0);

  const heroIsBillsOnly = !hasSubscriptions && hasBills;
  const heroMonthly = heroIsBillsOnly ? bills.monthly : overview.monthly;
  const heroYearly = heroIsBillsOnly ? bills.yearly : overview.yearly;
  const heroCount = heroIsBillsOnly
    ? `${bills.activeCount} ${bills.activeCount === 1 ? 'bill' : 'bills'}`
    : `${overview.activeCount} active${overview.trialCount > 0 ? ` · ${overview.trialCount} on trial` : ''}`;

  const heroAmountText = money(periodMode === 'monthly' ? heroMonthly : heroYearly);
  const leftBentoAmountText = money(hasSubscriptions && hasBills ? bills.monthly : upcomingTotal);
  const rightBentoAmountText = money(heroIsBillsOnly ? bills.spentThisYear : overview.spentThisYear);

  return (
    <Screen
      title="Overview"
      eyebrow={fromDateKey(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}>
      {/* Elevated Hero Card with Monthly / Yearly toggle */}
      <Card style={[styles.heroCard, { backgroundColor: theme.heroSurface, borderColor: theme.heroBorder }]}>
        <View style={styles.heroTop}>
          <ThemedText type="eyebrow" themeColor="textSecondary" style={styles.flexShrink}>
            {heroIsBillsOnly ? 'Bills' : 'Subscriptions'}
          </ThemedText>
          <PeriodToggle value={periodMode} onChange={setPeriodMode} />
        </View>
        <ThemedText type="stat" style={heroStatStyle(heroAmountText)}>
          {heroAmountText}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {periodMode === 'monthly' ? `${money(heroYearly)} a year` : `${money(heroMonthly)} a month`} · {heroCount}
        </ThemedText>
      </Card>

      {/* 2-up Bento Metric Row */}
      <View style={styles.bentoRow}>
        {hasSubscriptions && hasBills ? (
          <Card style={styles.bentoCard}>
            <ThemedText type="eyebrow" themeColor="textSecondary">
              Bills / mo
            </ThemedText>
            <ThemedText type="subtitle" style={[styles.bentoStat, bentoStatStyle(leftBentoAmountText)]}>
              {leftBentoAmountText}
            </ThemedText>
            <View style={styles.bentoSub}>
              <ThemedText type="small" themeColor="textSecondary">
                {bills.activeCount} {bills.activeCount === 1 ? 'bill' : 'bills'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.tabular}>
                {money(bills.spentThisYear)} in {year}
              </ThemedText>
            </View>
          </Card>
        ) : (
          <Card style={styles.bentoCard}>
            <ThemedText type="eyebrow" themeColor="textSecondary">
              Next {UPCOMING_DAYS} days
            </ThemedText>
            <ThemedText type="subtitle" style={[styles.bentoStat, bentoStatStyle(leftBentoAmountText)]}>
              {leftBentoAmountText}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {overview.upcoming.length} {overview.upcoming.length === 1 ? 'charge' : 'charges'}
            </ThemedText>
          </Card>
        )}

        <Card style={styles.bentoCard}>
          <View style={styles.bentoHeader}>
            <ThemedText type="eyebrow" themeColor="textSecondary" style={styles.flexShrink}>
              {heroIsBillsOnly ? `Paid in ${year}` : `Spent in ${year}`}
            </ThemedText>
            {!heroIsBillsOnly && (
              <InfoButton topic={`Spent in ${year}`} open={spentInfo.open} onPress={spentInfo.toggle} />
            )}
          </View>
          <ThemedText type="subtitle" style={[styles.bentoStat, bentoStatStyle(rightBentoAmountText)]}>
            {rightBentoAmountText}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {spentInfo.open
              ? "Charged since Jan 1, including cancelled ones. Bills aren't counted."
              : 'Year to date'}
          </ThemedText>
        </Card>
      </View>

      {overview.trialsEnding.length > 0 && (
        <Section title="Trials ending soon" dividers="inset">
          {overview.trialsEnding.map(({ sub, date, amount }) => (
            <SubscriptionRow
              key={sub.id}
              sub={sub}
              today={today}
              detail={trialDeadline(date, today)}
              detailColor="trial"
              amount={money(amount)}
              amountDetail="then"
            />
          ))}
        </Section>
      )}

      {overview.recentlyConverted.length > 0 && (
        <Section title="Trials now paid" dividers="inset">
          {overview.recentlyConverted.map(({ sub, date, amount, cycle }) => (
            <SubscriptionRow
              key={sub.id}
              sub={sub}
              today={today}
              detail={`Trial ended ${daysAgo(daysBetween(date, today))}`}
              amount={money(amount)}
              amountDetail={`per ${formatCycle(cycle)}`}
            />
          ))}
        </Section>
      )}

      <Section
        title={`Next ${UPCOMING_DAYS} days`}
        dividers={overview.upcoming.length > 0 ? 'inset' : 'none'}
        footer={
          overview.upcoming.length > 0 ? (
            <InfoRow
              label={`Total, ${overview.upcoming.length} ${overview.upcoming.length === 1 ? 'charge' : 'charges'}`}
              value={money(upcomingTotal)}
              valueBold
            />
          ) : undefined
        }>
        {overview.upcoming.length === 0 ? (
          <ThemedText themeColor="textSecondary">No charges coming up.</ThemedText>
        ) : (
          overview.upcoming.slice(0, UPCOMING_SHOWN).map(({ sub, date, latest, amount }) => {
            const dueNow = isWithinRange(date, latest, today);
            const isImminent = !dueNow && daysBetween(today, date) <= 1;
            return (
              <SubscriptionRow
                key={`${sub.id}-${date}`}
                sub={sub}
                today={today}
                detail={[formatShortDateRange(date, latest, today), formatNearDay(date, latest, today)].filter(Boolean).join(' · ')}
                detailColor={isImminent ? 'trial' : 'textSecondary'}
                dueNow={dueNow}
                amount={money(amount)}
              />
            );
          })
        )}
      </Section>

      {overview.byCategory.length > 0 && (
        <Section title="By category">
          {/* Stacked horizontal proportion bar */}
          <View style={styles.stackedTrack}>
            {overview.byCategory.map(({ category, monthly }) => (
              <View
                key={category}
                style={[
                  styles.stackedSegment,
                  {
                    backgroundColor: CATEGORY_INFO[category].color,
                    flex: Math.max(monthly, 1),
                  },
                ]}
              />
            ))}
          </View>
          <View style={styles.categoryList}>
            {overview.byCategory.map(({ category, monthly }) => {
              const pct = categoryTotal > 0 ? Math.round((monthly / categoryTotal) * 100) : 0;
              const pctLabel = monthly > 0 && pct === 0 ? '<1%' : `${pct}%`;
              return (
                <CategoryBreakdownRow
                  key={category}
                  category={category}
                  amount={money(monthly)}
                  percentLabel={pctLabel}
                />
              );
            })}
          </View>
        </Section>
      )}

      {hasSubscriptions && (
        <Section title="Subscriptions, last 12 months">
          <SpendingChart months={monthlySpending(subs.filter((sub) => !isBill(sub)), today)} />
        </Section>
      )}
    </Screen>
  );
}

function PeriodToggle({ value, onChange }: { value: PeriodMode; onChange: (next: PeriodMode) => void }) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      style={[styles.toggleTrack, { backgroundColor: theme.backgroundElement, borderColor: theme.borderSubtle }]}>
      {(['monthly', 'yearly'] as const).map((mode) => {
        const selected = value === mode;
        return (
          <PressableScale
            key={mode}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            pressedScale={0.95}
            onPress={() => {
              haptic.select();
              onChange(mode);
            }}
            style={[styles.toggleOption, selected && { backgroundColor: theme.tint }]}>
            <ThemedText
              type="smallBold"
              themeColor={selected ? 'onTint' : 'textSecondary'}
              style={styles.toggleLabel}>
              {mode === 'monthly' ? 'Monthly' : 'Yearly'}
            </ThemedText>
          </PressableScale>
        );
      })}
    </View>
  );
}

function CategoryBreakdownRow({
  category,
  amount,
  percentLabel,
}: {
  category: Category;
  amount: string;
  percentLabel: string;
}) {
  const info = CATEGORY_INFO[category];
  return (
    <View style={styles.categoryRow}>
      <View style={[styles.miniBadge, { backgroundColor: `${info.color}20`, borderColor: `${info.color}38` }]}>
        <SymbolView name={info.icon} size={13} tintColor={info.color} />
      </View>
      <View style={styles.categoryLabelWrap}>
        <ThemedText type="small" numberOfLines={1} style={styles.categoryLabel}>
          {info.label}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={[styles.tabular, styles.noShrink]}>
          {percentLabel}
        </ThemedText>
      </View>
      <ThemedText type="smallBold" style={[styles.tabular, styles.noShrink]}>
        {amount}
      </ThemedText>
    </View>
  );
}

/** Scales the hero amount down cleanly for long numbers (e.g. CA$30,000.00) without Android truncation. */
function heroStatStyle(text: string) {
  if (text.length >= 14) return { fontSize: 26, lineHeight: 34 };
  if (text.length >= 12) return { fontSize: 32, lineHeight: 40 };
  if (text.length >= 10) return { fontSize: 36, lineHeight: 44 };
  return { fontSize: 42, lineHeight: 50 };
}

/** Scales half-width Bento card amounts down cleanly for long numbers so every digit stays visible. */
function bentoStatStyle(text: string) {
  if (text.length >= 13) return { fontSize: 15, lineHeight: 22 };
  if (text.length >= 11) return { fontSize: 17, lineHeight: 24 };
  if (text.length >= 9) return { fontSize: 19, lineHeight: 26 };
  return { fontSize: 22, lineHeight: 28 };
}

/** When to cancel a trial converting on `date` by, so it costs nothing. */
function trialDeadline(date: DateKey, today: DateKey) {
  const lastFreeDay = addDays(date, -1);
  if (lastFreeDay <= today) return 'Last free day';
  return `Cancel by ${formatShortDate(lastFreeDay, today)}`;
}

function daysAgo(days: number) {
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

const styles = StyleSheet.create({
  empty: {
    gap: Spacing.four,
    padding: Spacing.four,
    alignItems: 'center',
  },
  emptyIcons: {
    flexDirection: 'row',
    gap: Spacing.twoAndHalf,
    marginTop: Spacing.one,
  },
  emptyText: {
    gap: Spacing.one,
    alignItems: 'center',
  },
  emptyActions: {
    alignSelf: 'stretch',
    gap: Spacing.two,
  },
  centered: {
    textAlign: 'center',
  },
  flexShrink: {
    flexShrink: 1,
  },
  noShrink: {
    flexShrink: 0,
  },
  heroCard: {
    padding: Spacing.four,
    gap: Spacing.two,
    borderWidth: 1,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  toggleTrack: {
    flexDirection: 'row',
    borderRadius: Radius.full,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  toggleOption: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.twoAndHalf,
    paddingVertical: Spacing.one,
  },
  toggleLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  bentoRow: {
    flexDirection: 'row',
    gap: Spacing.twoAndHalf,
  },
  bentoCard: {
    flex: 1,
    minWidth: 0,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  bentoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.one,
  },
  bentoStat: {
    fontSize: 22,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  bentoSub: {
    gap: 1,
  },
  stackedTrack: {
    flexDirection: 'row',
    height: 10,
    borderRadius: Radius.full,
    overflow: 'hidden',
    gap: 2,
    marginBottom: Spacing.one,
  },
  stackedSegment: {
    height: '100%',
    borderRadius: 2,
  },
  categoryList: {
    gap: Spacing.two,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoAndHalf,
    paddingVertical: Spacing.half,
  },
  miniBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderCurve: 'continuous',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  categoryLabelWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  categoryLabel: {
    flexShrink: 1,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
