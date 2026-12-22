import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CategoryBadge } from '@/components/category-badge';
import { showDialog } from '@/components/dialog';
import { Icon } from '@/components/icon';
import { useScrollTitle } from '@/components/page-header';
import { PressableScale } from '@/components/pressable-scale';
import { ScrollView } from '@/components/scroll-view';
import { InfoRow, Section } from '@/components/section';
import { StatusPill } from '@/components/status-pill';
import { ThemedText } from '@/components/themed-text';
import { CATEGORY_INFO, KIND_WORDS } from '@/constants/categories';
import { Elevation, Radius, Spacing } from '@/constants/theme';
import {
  chargeDueNow,
  chargesSoFar,
  currentPrice,
  deletePeriod,
  deletePriceChange,
  deleteSubscription,
  endsOn,
  expectedCharge,
  setCancelled,
  setChargePaid,
  spentSoFar,
  statusOf,
  trialWontConvert,
  typedPrice,
  useSubscription,
  type Subscription,
} from '@/db/subscriptions';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import {
  chargeOn,
  cycleOn,
  finalEnd,
  firstPaymentDate,
  formatCycle,
  formatChargeWindow,
  formatCycleAdverb,
  formatRenewsEarly,
  isDueNow,
  monthlyEquivalent,
  paymentsLeft,
  renewedCycleStart,
  stoppedSince,
  type BillingPeriod,
} from '@/lib/billing';
import { formatMoney, useCurrency } from '@/lib/currency';
import { haptic } from '@/lib/haptics';
import { formatTaxRate, taxOn } from '@/lib/tax';
import {
  addDays,
  daysBetween,
  formatDateKey,
  formatNearDay,
  formatShortDateRange,
  type DateKey,
} from '@/lib/dates';
import { RECENTLY_CONVERTED_DAYS } from '@/lib/spending';
import { useColorScheme } from '@/lib/theme-preference';

/** "Dec 23", "Nov 25, tomorrow", "Nov 16 – 23": the day, and how near only for a single day that near. */
function dueDay(from: DateKey, to: DateKey, today: DateKey) {
  return [formatShortDateRange(from, to, today), formatNearDay(from, to, today)].filter(Boolean).join(', ');
}

/** Past charges shown before "Show all". */
const CHARGES_SHOWN = 6;

export default function SubscriptionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sub = useSubscription(Number(id));
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}>
      {sub === null && <ThemedText themeColor="textSecondary">This subscription no longer exists.</ThemedText>}
      {sub && <SubscriptionDetails sub={sub} />}
    </ScrollView>
  );
}

function SubscriptionDetails({ sub }: { sub: Subscription }) {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const today = useToday();
  const theme = useTheme();
  const money = (minor: number) => formatMoney(minor, currency);

  const status = statusOf(sub, today);
  const isBill = sub.kind === 'bill';
  const words = KIND_WORDS[sub.kind];
  const next = expectedCharge(sub, today);
  const ends = endsOn(sub, today);
  // For one ending on a set day (a mortgage paid off then), the charges still to come before it.
  const left = ends !== null && next !== null ? paymentsLeft(sub, next.date, ends) : [];
  const price = next?.amount ?? currentPrice(sub, today);
  const cycle = next?.cycle ?? cycleOn(sub, today);
  const stopped = stoppedSince(sub, today);
  const cancelledOn = finalEnd(sub);
  const firstPayment = firstPaymentDate(sub);
  const reminder = sub.reminderDaysBefore;
  const chargeWindow = sub.chargeWindowDays;
  // A charge billed around a day that may land any day now, which can be marked paid once it has.
  const dueNow = status === 'active' && next !== null && chargeDueNow(sub, next.date, today);
  // For one that renews early, when what's paid for runs out: the day the cycle the next charge renews begins.
  const paidUntil = status === 'active' && next !== null ? renewedCycleStart(sub, next.date) : null;

  const markPaid = async () => {
    if (!next) return;
    await setChargePaid(db, sub.id, next.date, true);
    haptic.success();
  };

  const editCancellation = () => router.push({ pathname: '/subscription/cancel', params: { id: String(sub.id) } });
  const startPlan = (kind: 'resume' | 'change') =>
    router.push({ pathname: '/subscription/plan', params: { id: String(sub.id), kind } });
  // A cancellation still ahead is simply undone; after it, resuming starts charging again from a chosen day.
  const resume = () => (cancelledOn !== null && cancelledOn > today ? setCancelled(db, sub.id, null) : startPlan('resume'));
  const canChangePlan = cancelledOn === null || cancelledOn > today;

  const remove = () =>
    showDialog({
      title: `Delete ${sub.name}?`,
      message: `Its price history goes too, and it drops out of what you spent. To keep that, ${isBill ? 'set an end date' : 'mark it cancelled'} instead.`,
      cancelLabel: 'Keep it',
      confirm: {
        label: 'Delete',
        onPress: async () => {
          await deleteSubscription(db, sub.id);
          router.back();
        },
      },
    });

  const removePriceChange = (effectiveDate: string, amount: number) =>
    showDialog({
      title: 'Remove this price change?',
      message: `${money(amount)} from ${formatDateKey(effectiveDate)}`,
      cancelLabel: 'Keep',
      confirm: { label: 'Remove', onPress: () => deletePriceChange(db, sub.id, effectiveDate) },
    });

  // Newest first, each with the price before it.
  const history = sub.prices.map((change, i) => ({ ...change, previous: sub.prices[i - 1]?.amount })).reverse();
  const onHeroLayout = useScrollTitle(sub.name);

  return (
    <>
      {/* Compact Hero Header */}
      <View style={styles.hero} onLayout={onHeroLayout}>
        <CategoryBadge category={sub.category} size={60} />
        <View style={styles.heroText}>
          <View style={styles.heroEyebrowRow}>
            <ThemedText type="eyebrow" themeColor="textSecondary">
              {isBill ? `Bill · ${CATEGORY_INFO[sub.category].label}` : CATEGORY_INFO[sub.category].label}
            </ThemedText>
            <StatusPill status={status} kind={sub.kind} />
          </View>
          <ThemedText type="title" accessibilityRole="header" style={styles.heroTitle}>
            {sub.name}
          </ThemedText>
          <View style={styles.heroPriceRow}>
            <ThemedText type="stat" style={styles.heroPrice}>
              {money(price)}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.heroCycle}>
              / {formatCycle(cycle)}
            </ThemedText>
          </View>
        </View>
      </View>

      {/* 3-Button Quick-Action Strip */}
      <View style={styles.quickActions}>
        <QuickAction
          icon={{ ios: 'pencil', android: 'edit' }}
          label="Edit"
          onPress={() => router.push({ pathname: '/subscription/edit', params: { id: String(sub.id) } })}
        />
        <QuickAction
          icon={{ ios: 'tag', android: 'sell' }}
          label="Change price"
          onPress={() => router.push({ pathname: '/subscription/price-change', params: { id: String(sub.id) } })}
        />
        {cancelledOn ? (
          <QuickAction
            icon={{ ios: 'play.circle', android: 'play_circle' }}
            label={isBill ? 'Restart' : 'Resume'}
            onPress={resume}
          />
        ) : (
          <QuickAction
            icon={{ ios: 'pause.circle', android: 'pause_circle' }}
            label={isBill ? 'End date' : 'Cancel'}
            onPress={editCancellation}
          />
        )}
      </View>

      <TrialNotice sub={sub} today={today} />

      {dueNow && <Button title="Mark as paid" variant="primary" onPress={markPaid} />}

      <Section
        title={isBill ? 'Payments' : 'Billing'}
        dividers="full"
        action={
          canChangePlan && (
            <PressableScale accessibilityRole="button" hitSlop={8} onPress={() => startPlan('change')}>
              <ThemedText type="smallBold" themeColor="tint">
                Change plan
              </ThemedText>
            </PressableScale>
          )
        }>
        {next && (
          <InfoRow
            label={status === 'trial' ? 'Trial ends' : status === 'cancelled' ? 'Resumes' : dueNow ? 'Due now' : words.next}
            value={
              status === 'trial'
                ? dueDay(next.date, next.date, today)
                : dueDay(next.date, next.latest, today)
            }
            valueColor={status === 'trial' ? 'trial' : 'tint'}
            valueBold
          />
        )}
        {paidUntil !== null && paidUntil !== next?.date && <InfoRow label="Paid until" value={formatDateKey(paidUntil)} />}
        {ends && <InfoRow label="Ends" value={dueDay(ends, ends, today)} />}
        {left.length > 0 && (
          <InfoRow
            label="Payments left"
            value={`${left.length} · last ${formatDateKey(left[left.length - 1])}`}
          />
        )}
        {stopped && <InfoRow label={words.cancelled} value={formatDateKey(stopped)} />}
        <InfoRow label={isBill ? 'Paid' : 'Billed'} value={formatCycleAdverb(cycle)} />
        {sub.renewsEarlyDays > 0 && <InfoRow label="Renews" value={formatRenewsEarly(sub.renewsEarlyDays)} />}
        {chargeWindow > 0 && <InfoRow label={isBill ? 'Payment day' : 'Charge day'} value={`Up to ${formatChargeWindow(chargeWindow)} late`} />}
        {sub.businessDays && <InfoRow label="On weekends" value="Moved to Monday" />}
        {sub.tax.rate > 0 && (
          <InfoRow
            label={sub.tax.included ? 'Tax included' : 'Tax added'}
            value={`${money(taxOn(typedPrice(sub, next?.date ?? today), sub.tax))} (${formatTaxRate(sub.tax.rate)})`}
          />
        )}
        {cycle.unit !== 'month' || cycle.count !== 1 ? (
          <InfoRow label="Per month" value={`≈ ${money(monthlyEquivalent(price, cycle))}`} />
        ) : (
          <InfoRow label="Per year" value={money(price * 12)} />
        )}
        <InfoRow label={sub.isTrial ? 'First charge' : 'First payment'} value={formatDateKey(firstPayment)} />
        <InfoRow
          label="Reminder"
          value={reminder === null ? 'Off' : reminder === 0 ? 'On the day' : `${reminder} ${reminder === 1 ? 'day' : 'days'} before`}
        />
      </Section>

      <Section title="Spent" dividers="full">
        <InfoRow label={`In ${today.slice(0, 4)}`} value={money(spentSoFar(sub, `${today.slice(0, 4)}-01-01`, today))} valueBold />
        <InfoRow label="All time" value={money(spentSoFar(sub, firstPayment, today))} valueBold />
      </Section>

      <ChargeHistory sub={sub} today={today} />

      <BillingHistory sub={sub} today={today} />

      <Section
        title="Price history"
        info={history.length > 1 ? 'Tap × or long press a change to remove it.' : undefined}>
        {history.map((change, index) => {
          const isRemovable = change.previous !== undefined;
          const isLast = index === history.length - 1;
          const dotColor = index === 0 ? theme.tint : theme.border;
          return (
            <View key={change.effectiveDate} style={styles.timelineRow}>
              <View style={styles.timelineRail}>
                <View style={[styles.timelineDot, { backgroundColor: dotColor }]} />
                {!isLast && <View style={[styles.timelineLine, { backgroundColor: theme.border }]} />}
              </View>
              <PressableScale
                disabled={!isRemovable}
                accessibilityHint={isRemovable ? 'Long press to remove' : undefined}
                onLongPress={() => removePriceChange(change.effectiveDate, change.amount)}
                style={[styles.timelineContent, !isLast && styles.timelineContentSpaced]}>
                <View style={styles.priceText}>
                  <ThemedText type="smallBold" style={styles.tabular}>
                    {money(change.amount)}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {change.effectiveDate > today ? 'Upcoming, from' : 'Since'} {formatDateKey(change.effectiveDate)}
                  </ThemedText>
                </View>
                <View style={styles.priceTrailing}>
                  {change.previous !== undefined ? (
                    <PriceDelta from={change.previous} to={change.amount} />
                  ) : (
                    history.length > 1 && (
                      <View style={[styles.deltaPill, { backgroundColor: theme.backgroundSelected }]}>
                        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.deltaText}>
                          First price
                        </ThemedText>
                      </View>
                    )
                  )}
                  {isRemovable && (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Remove price change from ${formatDateKey(change.effectiveDate)}`}
                      hitSlop={8}
                      pressedScale={0.85}
                      onPress={() => removePriceChange(change.effectiveDate, change.amount)}>
                      <Icon name={{ ios: 'xmark.circle.fill', android: 'cancel' }} size={18} color="textSecondary" />
                    </PressableScale>
                  )}
                </View>
              </PressableScale>
            </View>
          );
        })}
        {sub.tax.rate > 0 && !sub.tax.included && (
          <ThemedText type="small" themeColor="textSecondary">
            Before tax
          </ThemedText>
        )}
      </Section>

      {sub.notes !== '' && (
        <Section title="Notes">
          <ThemedText>{sub.notes}</ThemedText>
        </Section>
      )}

      <View style={styles.actions}>
        {cancelledOn && (
          <Button
            title={isBill ? 'Change end date' : 'Change cancellation'}
            variant="secondary"
            onPress={editCancellation}
          />
        )}
        <Button title="Delete" variant="destructive" onPress={remove} />
      </View>
    </>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
}: {
  icon: { ios: SFSymbol; android: AndroidSymbol };
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={[
        styles.quickAction,
        Elevation[scheme],
        { backgroundColor: theme.backgroundElement, borderColor: theme.borderSubtle },
      ]}>
      <Icon name={icon} size={20} color="tint" />
      <ThemedText type="smallBold" style={styles.quickActionLabel} numberOfLines={1}>
        {label}
      </ThemedText>
    </PressableScale>
  );
}

/**
 * While a trial runs, when to cancel by to avoid paying; just after it converts, that it did, in
 * case that went unnoticed. Nothing otherwise.
 */
function TrialNotice({ sub, today }: { sub: Subscription; today: DateKey }) {
  const theme = useTheme();
  const currency = useCurrency();
  if (!sub.isTrial || trialWontConvert(sub)) return null;

  const firstPayment = firstPaymentDate(sub);
  const firstCharge = chargeOn(sub, firstPayment);
  const amount = formatMoney(firstCharge.amount, currency);
  const daysLeft = daysBetween(today, firstPayment);

  let title: string;
  let body: string;
  if (daysLeft > 0) {
    const lastFreeDay = addDays(firstPayment, -1);
    title = daysLeft === 1 ? 'Last free day: cancel today to pay nothing' : `${daysLeft} free days left`;
    body = `${amount} on ${formatDateKey(firstPayment)} unless you cancel by ${formatDateKey(lastFreeDay)}.`;
  } else if (sub.periods.length === 1 && sub.periods[0].end === null && -daysLeft < RECENTLY_CONVERTED_DAYS) {
    title = 'Your free trial has ended';
    body = `It turned paid ${daysLeft === 0 ? 'today' : `on ${formatDateKey(firstPayment)}`}, at ${amount} per ${formatCycle(firstCharge.cycle)}.`;
  } else {
    return null;
  }

  return (
    <Card style={{ backgroundColor: theme.trialSoft }}>
      <ThemedText type="smallBold" themeColor="trial">
        {title}
      </ThemedText>
      <ThemedText type="small">{body}</ThemedText>
    </Card>
  );
}

/**
 * Every charge paid so far, newest first: the latest few, then all on request. One due now that
 * hasn't landed isn't listed until it's marked paid or its last day passes. One marked paid while it
 * could still land says so, and a long press marks it not paid yet.
 */
function ChargeHistory({ sub, today }: { sub: Subscription; today: DateKey }) {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const [showAll, setShowAll] = useState(false);
  const charges = chargesSoFar(sub, firstPaymentDate(sub), today).reverse();
  if (charges.length === 0) return null;
  const shown = showAll ? charges : charges.slice(0, CHARGES_SHOWN);
  // Only while it could still land does being marked paid change anything.
  const undoable = (date: DateKey) => sub.paidCharges.includes(date) && isDueNow(date, sub.chargeWindowDays, today);

  const unmark = (date: DateKey) =>
    showDialog({
      title: 'Mark as not paid yet?',
      message: `The charge from ${formatDateKey(date)} shows as due again until it lands.`,
      cancelLabel: 'Keep as paid',
      confirm: { label: 'Not paid yet', onPress: () => setChargePaid(db, sub.id, date, false) },
    });

  return (
    <Section
      title={`${sub.kind === 'bill' ? 'Payments' : 'Charges'} · ${charges.length}`}
      dividers="full"
      action={
        charges.length > CHARGES_SHOWN && (
          <PressableScale accessibilityRole="button" hitSlop={8} onPress={() => setShowAll((all) => !all)}>
            <ThemedText type="smallBold" themeColor="tint">
              {showAll ? 'Show fewer' : 'Show all'}
            </ThemedText>
          </PressableScale>
        )
      }>
      {shown.map((charge) =>
        undoable(charge.date) ? (
          <PressableScale
            key={charge.date}
            accessibilityHint="Long press to mark as not paid yet"
            onLongPress={() => unmark(charge.date)}>
            <InfoRow label={`${formatDateKey(charge.date)} · paid`} value={formatMoney(charge.amount, currency)} />
          </PressableScale>
        ) : (
          <InfoRow key={charge.date} label={formatDateKey(charge.date)} value={formatMoney(charge.amount, currency)} />
        )
      )}
    </Section>
  );
}

/**
 * The plans it's been on and the breaks between them, newest first, once there's more than one.
 * Long pressing (or tapping × on) a later period removes it: undoing a plan change, or a resume.
 */
function BillingHistory({ sub, today }: { sub: Subscription; today: DateKey }) {
  const db = useSQLiteContext();
  const theme = useTheme();
  if (sub.periods.length < 2) return null;

  const describe = (period: BillingPeriod, i: number) => {
    const next = sub.periods[i + 1];
    const from = `${period.start > today ? 'From' : 'Since'} ${formatDateKey(period.start)}`;
    if (next && period.end === next.start) return `${from}, until the plan changed`;
    if (period.end === null) return from;
    const ended = `${from}, ${sub.kind === 'bill' ? 'ended' : 'cancelled'} ${formatDateKey(period.end)}`;
    return next ? `${ended}, resumed ${formatDateKey(next.start)}` : ended;
  };

  const remove = (period: BillingPeriod, i: number) => {
    const previous = sub.periods[i - 1];
    const what = previous.end === period.start ? 'plan change' : 'resume';
    showDialog({
      title: `Remove this ${what}?`,
      message:
        what === 'resume'
          ? `It goes back to being cancelled from ${formatDateKey(previous.end!)}. Price changes stay.`
          : 'The plan before it carries on instead. Price changes stay.',
      cancelLabel: 'Keep',
      confirm: { label: 'Remove', onPress: () => deletePeriod(db, sub.id, period.start) },
    });
  };

  const periods = sub.periods.map((period, i) => ({ period, i })).reverse();

  return (
    <Section title="Billing history" info="Tap × or long press a later plan or a resume to remove it.">
      {periods.map(({ period, i }, idx) => {
        const isLast = idx === periods.length - 1;
        return (
          <View key={period.start} style={styles.timelineRow}>
            <View style={styles.timelineRail}>
              <View style={[styles.timelineDot, { backgroundColor: idx === 0 ? theme.tint : theme.border }]} />
              {!isLast && <View style={[styles.timelineLine, { backgroundColor: theme.border }]} />}
            </View>
            <PressableScale
              disabled={i === 0}
              accessibilityHint={i === 0 ? undefined : 'Long press to remove'}
              onLongPress={() => remove(period, i)}
              style={[styles.timelineContent, !isLast && styles.timelineContentSpaced]}>
              <View style={styles.priceText}>
                <ThemedText type="smallBold">{formatCycleAdverb(period.cycle)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {describe(period, i)}
                </ThemedText>
              </View>
              {i !== 0 && (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`Remove billing period from ${formatDateKey(period.start)}`}
                  hitSlop={8}
                  pressedScale={0.85}
                  onPress={() => remove(period, i)}>
                  <Icon name={{ ios: 'xmark.circle.fill', android: 'cancel' }} size={18} color="textSecondary" />
                </PressableScale>
              )}
            </PressableScale>
          </View>
        );
      })}
    </Section>
  );
}

/** "+30%" in a soft danger pill for a rise, "−10%" in a soft positive pill for a drop. */
function PriceDelta({ from, to }: { from: number; to: number }) {
  const theme = useTheme();
  if (from === 0 || to === from) return null;
  const percent = Math.round(((to - from) / from) * 100);
  const rose = to > from;
  return (
    <View style={[styles.deltaPill, { backgroundColor: rose ? theme.dangerSoft : theme.positiveSoft }]}>
      <ThemedText
        type="smallBold"
        themeColor={rose ? 'danger' : 'positive'}
        style={[styles.tabular, styles.deltaText]}>
        {rose ? '+' : '−'}
        {Math.abs(percent)}%
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.screen,
    paddingTop: Spacing.two,
    gap: Spacing.four,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.half,
  },
  heroEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  heroTitle: {
    fontSize: 26,
    lineHeight: 32,
  },
  heroPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Spacing.one + 2,
    marginTop: Spacing.half,
  },
  heroPrice: {
    fontSize: 28,
    lineHeight: 34,
  },
  heroCycle: {
    fontSize: 15,
  },
  quickActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
    paddingVertical: Spacing.twoAndHalf,
    paddingHorizontal: Spacing.two,
    borderRadius: Radius.large,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  quickActionLabel: {
    fontSize: 13,
    lineHeight: 17,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: Spacing.twoAndHalf,
  },
  timelineRail: {
    width: 14,
    alignItems: 'center',
    paddingTop: 5,
  },
  timelineDot: {
    width: 9,
    height: 9,
    borderRadius: Radius.full,
  },
  timelineLine: {
    width: 1.5,
    flex: 1,
    marginTop: 4,
    marginBottom: -5,
    borderRadius: Radius.full,
  },
  timelineContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  timelineContentSpaced: {
    paddingBottom: Spacing.three,
  },
  priceText: {
    flex: 1,
    gap: Spacing.half,
  },
  priceTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  deltaPill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
  },
  deltaText: {
    fontSize: 12,
    lineHeight: 16,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  actions: {
    gap: Spacing.twoAndHalf,
  },
});
