import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { ChipGroup } from '@/components/chip-group';
import { CycleField, parseCycle } from '@/components/cycle-field';
import { DateField } from '@/components/date-field';
import { Field, TextField } from '@/components/field';
import { FormScreen } from '@/components/form-screen';
import { Icon } from '@/components/icon';
import { LabelWithInfo } from '@/components/info';
import { PageHeader } from '@/components/page-header';
import { PressableScale } from '@/components/pressable-scale';
import { ScrollView } from '@/components/scroll-view';
import { ThemedText } from '@/components/themed-text';
import { CATEGORY_INFO, KIND_CATEGORIES, toKind, type Category, type Kind } from '@/constants/categories';
import { suggestTemplates, type SubscriptionTemplate } from '@/constants/templates';
import { Spacing } from '@/constants/theme';
import {
  createSubscription,
  typedPrice,
  updateSubscription,
  useSubscription,
  type Subscription,
  type SubscriptionInput,
} from '@/db/subscriptions';
import { useTheme } from '@/hooks/use-theme';
import {
  canMoveWeekends,
  endAfterLastDay,
  formatChargeWindow,
  formatCycle,
  formatRenewsEarly,
  lastPeriod,
  maxChargeWindowDays,
  maxRenewsEarlyDays,
  paymentDate,
  paymentsBetween,
  type Billing,
  type ChargeRules,
  type Cycle,
  type CycleUnit,
} from '@/lib/billing';
import { currencyDecimals, formatMoney, moneyPlaceholder, parseMoney, useCurrency, type Currency } from '@/lib/currency';
import { addDays, addMonthsClamped, formatDateKey, fromDateKey, todayKey, type DateKey } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import { requestNotificationPermission } from '@/lib/renewal-reminders';
import { formatTaxRate, parseTaxRate, priceFieldLabel, taxOn, taxRateInputText, withTax, type Tax } from '@/lib/tax';
import { useDefaultTax } from '@/lib/tax-setting';

const REMINDER_OPTIONS = [-1, 0, 1, 3, 7] as const;
type ReminderOption = (typeof REMINDER_OPTIONS)[number];

const DEFAULT_REMINDER_DAYS = 3;

/** How late a charge can land, in days: for ones billed around a day rather than on it. */
const CHARGE_WINDOW_OPTIONS = [0, 3, 7, 14];

/** How many days ahead it renews: for ones charged before the cycle they pay for begins, like domains. */
const RENEWS_EARLY_OPTIONS = [0, 7, 14, 30, 60];

/** Renewing early is offered from cycles this many days ahead fit in (two months and up), or once it's been set. */
const RENEWS_EARLY_SHOWN_FROM = 30;

/** `standard` that are at most `max`, plus one already saved that isn't among them, in order. */
function dayOptions(standard: number[], saved: number, max: number) {
  const options = saved > 0 && !standard.includes(saved) ? [...standard, saved] : standard;
  return options.filter((days) => days <= max).sort((a, b) => a - b);
}

/** The choices that fit `cycle` (a window can't be as long as the gap between charges), keeping one already saved. */
function chargeWindowOptions(cycle: Cycle | null, saved: number, rules: ChargeRules) {
  return dayOptions(CHARGE_WINDOW_OPTIONS, saved, cycle ? maxChargeWindowDays(cycle, rules) : 0);
}

function chargeWindowLabel(days: number) {
  return days === 0 ? 'On the day' : `Up to ${formatChargeWindow(days)} late`;
}

function renewsEarlyLabel(days: number) {
  if (days === 0) return 'On the day';
  const text = formatRenewsEarly(days);
  return text[0].toUpperCase() + text.slice(1);
}

/** What the tax comes to on `price`, or where the rate came from when there's no price to show it on. */
function taxHint(price: number | null, tax: Tax, currency: Currency, regionName: string | null) {
  if (tax.rate === 0) {
    return regionName ? '' : 'Set a default in Settings.';
  }
  if (price === null) return tax.included ? 'The price includes it.' : "It's added on top of the price.";
  const money = (minor: number) => formatMoney(minor, currency);
  return tax.included
    ? `${money(price)} includes ${money(taxOn(price, tax))} tax.`
    : `${money(price)} + ${money(taxOn(price, tax))} tax: ${money(withTax(price, tax))} charged.`;
}

function reminderLabel(days: ReminderOption) {
  if (days === -1) return 'Off';
  if (days === 0) return 'Same day';
  return days === 1 ? '1 day before' : `${days} days before`;
}

/**
 * Adds a subscription or bill (of the `kind` asked for, from the tab it was added on), or edits the
 * one in `id`. Which kind it is stays as it was added.
 */
export default function EditSubscriptionScreen() {
  const { id, kind } = useLocalSearchParams<{ id?: string; kind?: string }>();
  const existing = useSubscription(Number(id ?? 0));

  if (id === undefined) return <SubscriptionForm kind={toKind(kind ?? '')} />;
  return existing ? <SubscriptionForm existing={existing} kind={existing.kind} /> : null;
}

function SubscriptionForm({ existing, kind }: { existing?: Subscription; kind: Kind }) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const currency = useCurrency();

  const [name, setName] = useState(existing?.name ?? '');
  const [priceText, setPriceText] = useState('');
  // With several billing periods (after a resume or plan change), the form edits the first one's
  // start and the latest one's cycle.
  const existingCycle = existing && lastPeriod(existing).cycle;
  const [cycleCountText, setCycleCountText] = useState(String(existingCycle?.count ?? 1));
  const [cycleUnit, setCycleUnit] = useState<CycleUnit>(existingCycle?.unit ?? 'month');
  const [firstPaymentDate, setFirstPaymentDate] = useState(existing ? existing.periods[0].start : todayKey());
  const [trialSwitch, setTrialSwitch] = useState(existing?.isTrial ?? false);
  const [category, setCategory] = useState<Category>(existing?.category ?? KIND_CATEGORIES[kind][0]);
  const [reminder, setReminder] = useState<ReminderOption>(
    existing ? ((existing.reminderDaysBefore ?? -1) as ReminderOption) : DEFAULT_REMINDER_DAYS
  );
  const [chargeWindow, setChargeWindow] = useState(existing?.chargeWindowDays ?? 0);
  const [renewsEarly, setRenewsEarly] = useState(existing?.renewsEarlyDays ?? 0);
  const [businessDaysSwitch, setBusinessDaysSwitch] = useState(existing?.businessDays ?? false);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  // Adding only: a discounted first payment, after which the regular price applies.
  const [introSwitch, setIntroSwitch] = useState(false);
  const [introPriceText, setIntroPriceText] = useState('');
  // Adding a bill only: the last payment, for one that ends on a known day (a mortgage's payoff).
  // After that, the end changes through "Set end date".
  const [hasLastPayment, setHasLastPayment] = useState(false);
  const [lastPaymentDate, setLastPaymentDate] = useState<DateKey>(() => addMonthsClamped(todayKey(), 12 * 25));
  const [saving, setSaving] = useState(false);
  // New ones start from the Settings region; each keeps its own rate after that.
  const { region, tax: defaultTax } = useDefaultTax();
  const [initialTax] = useState(existing?.tax ?? defaultTax);
  const [taxRateText, setTaxRateText] = useState(initialTax.rate === 0 ? '' : taxRateInputText(initialTax.rate));
  const [taxIncluded, setTaxIncluded] = useState(initialTax.included);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const isBill = kind === 'bill';
  // Bills have no free trials, intro prices or early renewals.
  const isTrial = !isBill && trialSwitch;
  const hasIntroPrice = !isBill && !existing && introSwitch;
  const price = parseMoney(priceText, currency);
  const introPrice = hasIntroPrice ? parseMoney(introPriceText, currency) : null;
  const taxRate = taxRateText.trim() === '' ? 0 : parseTaxRate(taxRateText);
  const tax: Tax = { rate: taxRate ?? 0, included: taxIncluded };
  // Editing, the price is the current one from the price history.
  const shownPrice = existing ? typedPrice(existing) : price;
  const cycle = parseCycle(cycleCountText, cycleUnit);
  const multiplePeriods = (existing?.periods.length ?? 0) > 1;
  // Moving weekend charges to Monday needs a few days between them, so it's not for daily plans.
  const showBusinessDays = cycle !== null && canMoveWeekends(cycle);
  const businessDays = showBusinessDays && businessDaysSwitch;
  // With several periods, the first keeps its own cycle.
  const firstCycle = multiplePeriods ? existing!.periods[0].cycle : cycle;
  // When the first payment is really taken, which a weekend can move.
  const firstCharge = firstCycle
    ? paymentDate({ start: firstPaymentDate, cycle: firstCycle }, 0, { businessDays, isTrial })
    : firstPaymentDate;
  // The first period has to keep at least its first charge before the next one takes over.
  const firstPeriodEnd = multiplePeriods ? existing!.periods[0].end : null;
  const firstPaymentValid = firstPeriodEnd === null || firstCharge < firstPeriodEnd;
  const introPriceValid = !hasIntroPrice || introPrice !== null;
  const endsOnSetDay = isBill && !existing && hasLastPayment;
  const lastPaymentValid = !endsOnSetDay || lastPaymentDate >= firstPaymentDate;
  const valid =
    name.trim() !== '' &&
    cycle !== null &&
    firstPaymentValid &&
    taxRate !== null &&
    (existing !== undefined || price !== null) &&
    introPriceValid &&
    lastPaymentValid;
  const suggestions = existing ? [] : suggestTemplates(name, kind);
  const savedRenewsEarly = existing?.renewsEarlyDays ?? 0;
  const renewsEarlyMax = cycle ? maxRenewsEarlyDays(cycle, businessDays) : 0;
  const renewsEarlyOptions = dayOptions(RENEWS_EARLY_OPTIONS, savedRenewsEarly, renewsEarlyMax);
  const showRenewsEarly =
    !isBill && renewsEarlyOptions.length > 1 && (renewsEarlyMax >= RENEWS_EARLY_SHOWN_FROM || savedRenewsEarly > 0);
  // One left too early for a shorter cycle renews on the day.
  const renewsEarlyDays = showRenewsEarly && renewsEarlyOptions.includes(renewsEarly) ? renewsEarly : 0;
  const rules: ChargeRules = { renewsEarlyDays, businessDays, isTrial };
  const windowOptions = chargeWindowOptions(cycle, existing?.chargeWindowDays ?? 0, rules);
  // A daily plan, or a window left too long by a shorter cycle or an early renewal, charges on the day.
  const chargeWindowDays = windowOptions.includes(chargeWindow) ? chargeWindow : 0;
  // The first two renewals, to show what renewing early means. Only with one plan: after a plan
  // change the renewals follow the later plans.
  const renewals =
    cycle && renewsEarlyDays > 0 && !multiplePeriods
      ? [1, 2].map((n) => formatDateKey(paymentDate({ start: firstPaymentDate, cycle }, n, rules)))
      : null;
  // What the intro discount comes to: the first payment at its price, then the regular one.
  const introSummary =
    cycle && price !== null && introPrice !== null
      ? `${formatMoney(withTax(introPrice, tax), currency)} on ${formatDateKey(firstCharge)}, then ${formatMoney(
          withTax(price, tax),
          currency
        )} from ${formatDateKey(paymentDate({ start: firstPaymentDate, cycle }, 1, rules))}.`
      : null;
  // How many payments a bill ending on a set day makes, and the real last one: the last payment
  // day on or before the one picked.
  const newBill: Billing | null =
    endsOnSetDay && cycle ? { periods: [{ start: firstPaymentDate, cycle, end: null }], prices: [], businessDays } : null;
  const end = newBill && lastPaymentValid ? endAfterLastDay(newBill, lastPaymentDate) : null;
  const payments = newBill && end ? paymentsBetween(newBill, firstPaymentDate, addDays(end, -1)) : [];

  const advancedSummary = [
    tax.rate > 0
      ? `${formatTaxRate(tax.rate)} ${region?.taxName ?? 'tax'} ${tax.included ? 'included' : 'added'}`
      : 'No tax',
    hasIntroPrice ? 'Intro price' : null,
    businessDays ? 'Business days' : null,
    renewsEarlyDays > 0 ? formatRenewsEarly(renewsEarlyDays) : null,
    chargeWindowDays > 0 ? `Up to ${formatChargeWindow(chargeWindowDays)} late` : 'Exact day',
  ]
    .filter(Boolean)
    .join(' · ');

  const applyTemplate = (template: SubscriptionTemplate) => {
    setName(template.name);
    setCategory(template.category);
    setCycleCountText(String(template.cycle.count));
    setCycleUnit(template.cycle.unit);
  };

  const save = async () => {
    if (!valid || !cycle) return;
    setSaving(true);
    const input: SubscriptionInput = {
      name: name.trim(),
      kind,
      category,
      cycle,
      firstPaymentDate,
      isTrial,
      reminderDaysBefore: reminder === -1 ? null : reminder,
      chargeWindowDays,
      renewsEarlyDays,
      businessDays,
      tax,
      notes: notes.trim(),
    };
    try {
      if (existing) await updateSubscription(db, existing.id, input);
      else await createSubscription(db, input, price!, introPrice, end);
      haptic.success();
      // Asked here, when a reminder has just been set up, rather than out of nowhere at launch.
      if (input.reminderDaysBefore !== null) requestNotificationPermission().catch(console.warn);
      router.back();
    } catch (error) {
      console.error(error);
      setSaving(false);
    }
  };

  return (
    <FormScreen
      footer={
        <Button
          title={existing ? 'Save' : isBill ? 'Add bill' : 'Add subscription'}
          onPress={save}
          disabled={!valid}
          loading={saving}
        />
      }>
      <PageHeader title={`${existing ? 'Edit' : 'New'} ${isBill ? 'bill' : 'subscription'}`} />

      {/* Card 1: Basics */}
      <Card style={styles.card}>
        <Field label="Name">
          <TextField
            value={name}
            onChangeText={setName}
            placeholder={isBill ? 'Mortgage, internet…' : 'Netflix, climbing gym…'}
            autoCapitalize="words"
            autoFocus={!existing}
            returnKeyType="next"
          />
          {suggestions.length > 0 && (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              accessibilityLabel="Suggestions"
              contentContainerStyle={styles.suggestions}>
              {suggestions.map((template) => (
                <Chip key={template.name} label={template.name} selected={false} onPress={() => applyTemplate(template)} />
              ))}
            </ScrollView>
          )}
        </Field>

        {!existing && (
          <Field label={priceFieldLabel(tax, currency, hasIntroPrice ? 'Regular price' : isBill ? 'Amount' : 'Price')}>
            <TextField
              value={priceText}
              onChangeText={setPriceText}
              placeholder={moneyPlaceholder(currency)}
              keyboardType={currencyDecimals(currency) === 0 ? 'number-pad' : 'decimal-pad'}
            />
            {tax.rate > 0 && shownPrice !== null && (
              <ThemedText type="small" themeColor="textSecondary">
                {taxHint(shownPrice, tax, currency, region?.name ?? null)}
              </ThemedText>
            )}
          </Field>
        )}
      </Card>

      {/* Card 2: Schedule */}
      <Card style={styles.card}>
        <Field label={isBill ? 'Paid every' : 'Billed every'}>
          <CycleField
            countText={cycleCountText}
            onCountTextChange={setCycleCountText}
            unit={cycleUnit}
            onUnitChange={setCycleUnit}
          />
          {multiplePeriods && (
            <ThemedText type="small" themeColor="textSecondary">
              To switch from a date, use “Change plan”.
            </ThemedText>
          )}
        </Field>

        <Field
          label={isTrial ? 'Trial ends, first charge on' : 'First payment'}
          info={
            isTrial || multiplePeriods
              ? undefined
              : renewsEarlyDays > 0
                ? 'The day you bought it, not a renewal: renewals are counted on from it.'
                : isBill
                  ? 'Any past payment works: the ones after it are counted on from it.'
                  : 'Any past charge works: renewals are counted on from it.'
          }>
          <DateField value={firstPaymentDate} onChange={setFirstPaymentDate} defaultDate={new Date()} />
          {!firstPaymentValid && (
            <ThemedText type="small" themeColor="danger">
              Pick a day before {formatDateKey(firstPeriodEnd!)}, when its billing first changed.
            </ThemedText>
          )}
        </Field>

        {!isBill && (
          <SwitchRow title="Free trial" value={trialSwitch} onValueChange={setTrialSwitch} color={theme.trial} />
        )}

        {isBill && !existing && (
          <>
            <SwitchRow title="Ends on a set day" value={hasLastPayment} onValueChange={setHasLastPayment} />

            {hasLastPayment && (
              <Field label="Last payment">
                <DateField
                  value={lastPaymentDate}
                  onChange={setLastPaymentDate}
                  defaultDate={fromDateKey(lastPaymentDate)}
                  minimumDate={fromDateKey(firstPaymentDate)}
                />
                {!lastPaymentValid ? (
                  <ThemedText type="small" themeColor="danger">
                    Pick a day on or after the first payment.
                  </ThemedText>
                ) : (
                  payments.length > 0 && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {payments.length === 1
                        ? `One payment, on ${formatDateKey(payments[0])}.`
                        : `${payments.length} payments, the last on ${formatDateKey(payments[payments.length - 1])}.`}
                    </ThemedText>
                  )
                )}
              </Field>
            )}
          </>
        )}
      </Card>

      {/* Card 3: Category & Reminders */}
      <Card style={styles.card}>
        <Field label="Category">
          <ChipGroup
            options={KIND_CATEGORIES[kind]}
            value={category}
            onChange={setCategory}
            label={(c) => CATEGORY_INFO[c].label}
            icon={(c) => CATEGORY_INFO[c].icon}
            iconColor={(c) => CATEGORY_INFO[c].color}
          />
        </Field>

        <Field label={isTrial ? 'Remind me before it ends' : isBill ? 'Remind me before it’s due' : 'Remind me before it renews'}>
          <ChipGroup options={REMINDER_OPTIONS} value={reminder} onChange={setReminder} label={reminderLabel} />
        </Field>
      </Card>

      {/* Card 4: Collapsible Advanced Billing */}
      <Card style={styles.card}>
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ expanded: advancedOpen }}
          onPress={() => {
            haptic.select();
            setAdvancedOpen((open) => !open);
          }}
          style={styles.advancedHeader}>
          <View style={[styles.advancedIcon, { backgroundColor: theme.tintSoft }]}>
            <Icon name={{ ios: 'slider.horizontal.3', android: 'tune' }} size={18} color="tint" />
          </View>
          <View style={styles.advancedText}>
            <ThemedText type="smallBold">Advanced billing</ThemedText>
            <ThemedText
              type="small"
              themeColor={!advancedOpen && (taxRate === null || !introPriceValid) ? 'danger' : 'textSecondary'}
              numberOfLines={1}>
              {!advancedOpen && taxRate === null
                ? 'Invalid tax rate — tap to fix'
                : !advancedOpen && !introPriceValid
                  ? 'Enter first payment price'
                  : advancedSummary}
            </ThemedText>
          </View>
          <Icon
            name={{
              ios: advancedOpen ? 'chevron.up' : 'chevron.down',
              android: advancedOpen ? 'expand_less' : 'expand_more',
            }}
            size={18}
            color="textSecondary"
          />
        </PressableScale>

        {advancedOpen && (
          <View style={[styles.advancedBody, { borderTopColor: theme.borderSubtle }]}>
            {!existing && !isBill && (
              <>
                <SwitchRow
                  title="Discounted first payment"
                  info="An intro price, like a domain's first year. Renewals are at the regular price."
                  value={introSwitch}
                  onValueChange={setIntroSwitch}
                />

                {hasIntroPrice && (
                  <Field label={priceFieldLabel(tax, currency, 'First payment price')}>
                    <TextField
                      value={introPriceText}
                      onChangeText={setIntroPriceText}
                      placeholder={moneyPlaceholder(currency)}
                      keyboardType={currencyDecimals(currency) === 0 ? 'number-pad' : 'decimal-pad'}
                      accessibilityLabel="First payment price"
                    />
                    {introSummary && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {introSummary}
                      </ThemedText>
                    )}
                  </Field>
                )}
              </>
            )}

            <Field label="Tax (%)">
              <TextField
                value={taxRateText}
                onChangeText={setTaxRateText}
                placeholder="0"
                keyboardType="decimal-pad"
                accessibilityLabel="Tax rate in percent"
              />
              {taxRate === null ? (
                <ThemedText type="small" themeColor="danger">
                  Type a rate under 100, like 21 or 8.1.
                </ThemedText>
              ) : (
                taxHint(shownPrice, tax, currency, region?.name ?? null) !== '' && (
                  <ThemedText type="small" themeColor="textSecondary">
                    {taxHint(shownPrice, tax, currency, region?.name ?? null)}
                  </ThemedText>
                )
              )}
            </Field>

            {tax.rate > 0 && (
              <SwitchRow
                title="Price includes tax"
                info="Usual for VAT and GST. Turn off where tax is added at checkout, like US and Canadian sales tax."
                value={taxIncluded}
                onValueChange={setTaxIncluded}
              />
            )}

            {showBusinessDays && (
              <SwitchRow
                title="Business days only"
                info={`A ${isBill ? 'payment' : 'charge'} that falls on a weekend moves to the Monday after. Set the first payment to its usual day, like the 2nd, not one it was moved to.`}
                detail={
                  businessDays && firstCharge !== firstPaymentDate
                    ? `First ${isBill ? 'payment' : 'charge'} moves to Monday, ${formatDateKey(firstCharge)}.`
                    : undefined
                }
                value={businessDaysSwitch}
                onValueChange={setBusinessDaysSwitch}
              />
            )}

            {showRenewsEarly && (
              <Field
                label="Renews"
                info={
                  renewsEarlyDays === 0
                    ? 'For ones charged ahead of time, like a domain renewed 30 days before it expires, pick how early.'
                    : `Each renewal is charged ${formatChargeWindow(renewsEarlyDays)} before the ${formatCycle(cycle!)} it pays for begins.`
                }>
                <ChipGroup options={renewsEarlyOptions} value={renewsEarlyDays} onChange={setRenewsEarly} label={renewsEarlyLabel} />
                {renewals && (
                  <ThemedText type="small" themeColor="textSecondary">
                    Next renewals: {renewals[0]}, then {renewals[1]}.
                  </ThemedText>
                )}
              </Field>
            )}

            {windowOptions.length > 1 && (
              <Field
                label="Charged"
                info={
                  chargeWindowDays === 0
                    ? 'For ones that charge around a day, not on it (the weekend after, say), pick how late it can be.'
                    : `Set ${isTrial ? 'the trial end' : 'the first payment'} to the earliest day it charges. Each charge is shown as due up to ${formatChargeWindow(chargeWindowDays)} after that, and reminders come before the earliest day.`
                }>
                <ChipGroup options={windowOptions} value={chargeWindowDays} onChange={setChargeWindow} label={chargeWindowLabel} />
              </Field>
            )}
          </View>
        )}
      </Card>

      {/* Card 5: Notes */}
      <Card style={styles.card}>
        <Field label="Notes">
          <TextField
            value={notes}
            onChangeText={setNotes}
            placeholder={isBill ? 'Account number, lender, how it’s paid…' : 'Plan, account email, how to cancel…'}
            multiline
            style={styles.notes}
          />
        </Field>
      </Card>
    </FormScreen>
  );
}

/** A labelled switch, with an optional explanation behind an ⓘ and a line of detail under it. */
function SwitchRow({
  title,
  info,
  detail,
  value,
  onValueChange,
  color,
}: {
  title: string;
  info?: string;
  detail?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** The track's color when on; the accent by default. */
  color?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchText}>
        <LabelWithInfo label={title} info={info}>
          <ThemedText type="smallBold">{title}</ThemedText>
        </LabelWithInfo>
        {detail && (
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
        )}
      </View>
      <Switch
        value={value}
        onValueChange={(next) => {
          haptic.select();
          onValueChange(next);
        }}
        trackColor={{ true: color ?? theme.tint, false: theme.border }}
        thumbColor={theme.backgroundElement}
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.threeAndHalf,
    padding: Spacing.threeAndHalf,
  },
  suggestions: {
    gap: Spacing.two,
  },
  advancedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoAndHalf,
  },
  advancedIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  advancedText: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.half,
  },
  advancedBody: {
    gap: Spacing.threeAndHalf,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  switchText: {
    flex: 1,
  },
  notes: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
});
