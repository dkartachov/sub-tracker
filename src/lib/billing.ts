/**
 * When subscriptions charge and how much. Everything here is pure, so the screens, the spending
 * overview and the renewal reminders all agree, and it can be tested without a database.
 *
 * A subscription's billing is a list of periods. Each charges on its start day and then every
 * `cycle` after it, until its end (a cancellation) or the next period's start (a plan change),
 * whichever comes first. A cancelled subscription that's resumed gets a new period, so the time in
 * between charges nothing. Each charge costs the price in effect on that day, from the price
 * history, which runs across periods, plus tax when that's added on top (see `tax.ts`). A free trial is a subscription whose first period starts on
 * the day the trial converts.
 *
 * Some renew ahead of time (a domain renewed 30 days before it expires): with `renewsEarlyDays`, a
 * period's first charge is still on its start, but each later one comes that many days before the
 * cycle it renews would begin, so a domain bought on Nov 24 renews on Oct 25 every year after.
 *
 * Some are only charged on business days (a mortgage): with `businessDays`, a charge scheduled for a
 * weekend comes on the Monday after. Each is moved on its own, so they keep their scheduled day.
 */
import { addDays, addMonthsClamped, daysBetween, nextBusinessDay, type DateKey } from './dates';
import { withTax, type Tax } from './tax';

export const CYCLE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type CycleUnit = (typeof CYCLE_UNITS)[number];

export type Cycle = { count: number; unit: CycleUnit };

export type PriceChange = {
  /** In minor units (cents). */
  amount: number;
  effectiveDate: DateKey;
};

export type BillingPeriod = {
  /** The period's first charge. */
  start: DateKey;
  cycle: Cycle;
  /** No charges of this period on or after this day. Null while it runs on. */
  end: DateKey | null;
};

export type Billing = {
  /**
   * Oldest first, never empty, each starting after the one before. Every period but the last has
   * an end, on or before the next one's start: on it for a plan change, before it for a break.
   */
  periods: BillingPeriod[];
  /** Oldest first, never empty. The first one covers every charge before the next. */
  prices: PriceChange[];
  /** Tax on every charge. The prices are as typed, so without the tax when it's added on top. None if absent. */
  tax?: Tax;
  /**
   * How many days before each cycle begins it renews, for ones charged ahead of time (domains). A
   * period's first charge is on its start regardless. 0 or absent for renewing on the day.
   */
  renewsEarlyDays?: number;
  /** Whether a charge scheduled for a weekend comes on the Monday after. Absent for on the day. */
  businessDays?: boolean;
  /** Whether the first period starts as a free trial ends, which it does on its day, weekends included. */
  isTrial?: boolean;
};

type Periods = Pick<Billing, 'periods'> & ChargeRules;

/** What decides the day of each charge, besides its period. */
export type ChargeRules = Pick<Billing, 'renewsEarlyDays' | 'businessDays' | 'isTrial'>;

/** The rules for the charges of the `i`th period: only the first can start from a trial. */
function rulesFor({ renewsEarlyDays, businessDays, isTrial }: Periods, i: number): ChargeRules {
  return { renewsEarlyDays, businessDays, isTrial: isTrial && i === 0 };
}

/** The very first charge (for a trial, the day it converts). */
export function firstPaymentDate(billing: Periods): DateKey {
  return paymentDate(billing.periods[0], 0, rulesFor(billing, 0));
}

/** The last period's first charge, which a cancellation or plan change has to come after. */
export function lastPeriodFirstCharge(billing: Periods): DateKey {
  const i = billing.periods.length - 1;
  return paymentDate(billing.periods[i], 0, rulesFor(billing, i));
}

/** The last period, which a cancellation, a resume or a plan change acts on. */
export function lastPeriod(billing: Periods): BillingPeriod {
  return billing.periods[billing.periods.length - 1];
}

/** The last period's end: when charges stop for good, unless it's resumed. */
export function finalEnd(billing: Periods): DateKey | null {
  return lastPeriod(billing).end;
}

/** The same billing with the last period running on, as if it had never been cancelled. */
export function withoutFinalEnd<T extends Periods>(billing: T): T {
  const periods = billing.periods.slice();
  periods[periods.length - 1] = { ...lastPeriod(billing), end: null };
  return { ...billing, periods };
}

/** The index of the period `date` falls in: the latest started by then, or the first before any has. */
function periodIndexOn(billing: Periods, date: DateKey): number {
  let index = 0;
  billing.periods.forEach((period, i) => {
    if (period.start <= date) index = i;
  });
  return index;
}

/** The period `date` falls in: the latest started by then, or the first before any has. */
export function periodOn(billing: Periods, date: DateKey): BillingPeriod {
  return billing.periods[periodIndexOn(billing, date)];
}

/** The billing cycle in effect on `date`. */
export function cycleOn(billing: Periods, date: DateKey): Cycle {
  return periodOn(billing, date).cycle;
}

/**
 * When charges stopped, if they had by `date` and haven't started again: the end of the period
 * `date` falls in, once reached. Null while running, and before the first charge unless that was
 * already called off (a trial cancelled early).
 */
export function stoppedSince(billing: Periods, date: DateKey): DateKey | null {
  const { end } = periodOn(billing, date);
  return end !== null && end <= date ? end : null;
}

/**
 * When a running subscription stops, if it's been cancelled for a later day: the end of the run of
 * periods `today` is in, following plan changes. Null if it runs on.
 */
export function endsAfter(billing: Periods, today: DateKey): DateKey | null {
  const { periods } = billing;
  let i = periodIndexOn(billing, today);
  while (periods[i].end !== null && periods[i + 1]?.start === periods[i].end) i++;
  const { end } = periods[i];
  return end !== null && end > today ? end : null;
}

/** The day after a period's last possible charge: its end or the next period's start, whichever is first. */
function periodStop(periods: BillingPeriod[], i: number): DateKey | null {
  const { end } = periods[i];
  const next = periods[i + 1]?.start ?? null;
  if (end === null) return next;
  if (next === null) return end;
  return end < next ? end : next;
}

/**
 * The `n`th charge of a period, counting its start as 0. Computed from the start each time, so
 * months don't drift. After the first, each comes `earlyDays` before the cycle it renews begins
 * (see `renewsEarlyDays`), as much of that as fits the cycle. With `businessDays`, one scheduled for
 * a weekend is moved to the Monday after.
 */
export function paymentDate(period: Pick<BillingPeriod, 'start' | 'cycle'>, n: number, rules: ChargeRules = {}): DateKey {
  const date = scheduledDate(period, n, rules);
  const moves = movesWeekends(period.cycle, rules.businessDays) && !(rules.isTrial && n === 0);
  return moves ? nextBusinessDay(date) : date;
}

/** As `paymentDate`, before a weekend moves it. */
function scheduledDate(period: Pick<BillingPeriod, 'start' | 'cycle'>, n: number, rules: ChargeRules): DateKey {
  const date = cycleStart(period, n);
  return n === 0 ? date : addDays(date, -earlyDaysFor(period.cycle, rules.renewsEarlyDays, rules.businessDays));
}

/**
 * Whether weekend charges can move to Monday with `cycle`: its charges have to be 3 days apart or
 * more, or two could land on the same Monday.
 */
export function canMoveWeekends(cycle: Cycle): boolean {
  return shortestCycleDays(cycle) > WEEKEND_MOVE_DAYS;
}

function movesWeekends(cycle: Cycle, businessDays = false): boolean {
  return businessDays && canMoveWeekends(cycle);
}

/** The furthest a weekend moves a charge: from Saturday to Monday. */
const WEEKEND_MOVE_DAYS = 2;

/**
 * The charges of the period `date` falls in that are scheduled by then, from one close before it
 * on: any charge moved to `date` or past it is among them.
 */
function chargesScheduledBy(billing: Periods, date: DateKey) {
  const i = periodIndexOn(billing, date);
  const period = billing.periods[i];
  const rules = rulesFor(billing, i);
  const charges: { scheduled: DateKey; date: DateKey }[] = [];
  for (let n = cyclesBefore(period, date); ; n++) {
    const scheduled = scheduledDate(period, n, rules);
    if (scheduled > date) return charges;
    charges.push({ scheduled, date: paymentDate(period, n, rules) });
  }
}

/** The day the charge on `date` was scheduled for, before a weekend moved it. `date` itself if it wasn't moved. */
export function scheduledDay(billing: Periods, date: DateKey): DateKey {
  return chargesScheduledBy(billing, date).find((charge) => charge.date === date)?.scheduled ?? date;
}

/** The day the charge scheduled for `day` comes, the other way around from `scheduledDay`. */
export function chargeDay(billing: Periods, day: DateKey): DateKey {
  return chargesScheduledBy(billing, day).find((charge) => charge.scheduled === day)?.date ?? day;
}

/**
 * The end that keeps every charge scheduled up to `lastDay`: the day after it, or after the charge
 * when a weekend moves that past it. A mortgage with its last payment on a Saturday ends on Tuesday.
 */
export function endAfterLastDay(billing: Periods, lastDay: DateKey): DateKey {
  const last = chargesScheduledBy(billing, lastDay).reduce((latest, { date }) => (date > latest ? date : latest), lastDay);
  return addDays(last, 1);
}

/**
 * The end of each period once `businessDays` is turned on, so charges counted until then still are:
 * one just before the end isn't lost to it by moving to Monday. An end that's a plan change stays,
 * since the next plan takes over on it.
 */
export function endsMovingWeekends(billing: Periods): (DateKey | null)[] {
  return billing.periods.map((period, i) => {
    if (period.end === null) return null;
    const next = billing.periods[i + 1]?.start ?? null;
    const alone = { ...rulesFor(billing, i), businessDays: true, periods: [{ ...period, end: null }] };
    const end = endAfterLastDay(alone, addDays(period.end, -1));
    return next !== null && end >= next ? period.end : end;
  });
}

/** The day a period's `n`th cycle begins, counting its start as 0: its `n`th charge, if it didn't renew early. */
function cycleStart({ start, cycle }: Pick<BillingPeriod, 'start' | 'cycle'>, n: number) {
  switch (cycle.unit) {
    case 'day':
      return addDays(start, n * cycle.count);
    case 'week':
      return addDays(start, n * cycle.count * 7);
    case 'month':
      return addMonthsClamped(start, n * cycle.count);
    case 'year':
      return addMonthsClamped(start, n * cycle.count * 12);
  }
}

/**
 * A charge number whose date is on or before `date`, close below it, so searches don't step one
 * cycle at a time from the start. Counts every cycle at its longest, so it never overshoots.
 */
function cyclesBefore(period: BillingPeriod, date: DateKey) {
  const days = daysBetween(period.start, date);
  if (days <= 0) return 0;
  return Math.floor(days / (LONGEST_CYCLE_DAYS[period.cycle.unit] * period.cycle.count));
}

const LONGEST_CYCLE_DAYS: Record<CycleUnit, number> = { day: 1, week: 7, month: 31, year: 366 };

/** Every charge from `from` to `to`, both included, oldest first. */
export function paymentsBetween(billing: Periods, from: DateKey, to: DateKey): DateKey[] {
  const dates: DateKey[] = [];
  const { periods } = billing;
  periods.forEach((period, i) => {
    const rules = rulesFor(billing, i);
    const stop = periodStop(periods, i);
    if (period.start > to || (stop !== null && stop <= from)) return;
    // Renewing early only brings charges forward, so `cyclesBefore` still never overshoots. Weekends
    // move them back by less than the gap between them, so the ones it skips are still before `from`.
    for (let n = cyclesBefore(period, from); ; n++) {
      const date = paymentDate(period, n, rules);
      if (date > to || (stop !== null && date >= stop)) break;
      if (date >= from) dates.push(date);
    }
  });
  return dates;
}

/**
 * The charges still to come before charges stop on `end` (from `endsAfter`): from `from`, the next
 * charge, to the last one before `end`. How many payments are left on a mortgage paid off then.
 */
export function paymentsLeft(billing: Periods, from: DateKey, end: DateKey): DateKey[] {
  return end > from ? paymentsBetween(billing, from, addDays(end, -1)) : [];
}

/** The next charge on or after `from`, or null once cancelled. */
export function nextPaymentOnOrAfter(billing: Periods, from: DateKey): DateKey | null {
  const { periods } = billing;
  for (let i = 0; i < periods.length; i++) {
    const period = periods[i];
    const rules = rulesFor(billing, i);
    const stop = periodStop(periods, i);
    if (stop !== null && stop <= from) continue;
    for (let n = cyclesBefore(period, from); ; n++) {
      const date = paymentDate(period, n, rules);
      if (stop !== null && date >= stop) break;
      if (date >= from) return date;
    }
  }
  return null;
}

/**
 * When what's been paid for runs out, ignoring the final cancellation: the first charge after
 * `today`. A charge made today has paid for the period starting today, so it runs to the one after.
 * Cancelling from this day keeps every charge up to and including today's.
 */
export function paidPeriodEnd(billing: Periods, today: DateKey): DateKey {
  // Never null: without a final end there's always a next charge.
  return nextPaymentOnOrAfter(withoutFinalEnd(billing), addDays(today, 1))!;
}

/**
 * When what's paid for runs out if the charge on `date` (one of its charges) isn't made: the day
 * the cycle it renews begins. For one that renews early (see `renewsEarlyDays`) that's this many
 * days after it: a domain renewed on Oct 25 would otherwise expire on Nov 24. A period's first
 * charge starts a cycle rather than renewing one, so it's that day itself.
 */
export function renewedCycleStart(billing: Periods, date: DateKey): DateKey {
  const period = periodOn(billing, date);
  const scheduled = scheduledDay(billing, date);
  const earlyDays = earlyDaysFor(period.cycle, billing.renewsEarlyDays, billing.businessDays);
  return scheduled === period.start || earlyDays === 0 ? date : addDays(scheduled, earlyDays);
}

/** Whether a charge falls on `date`, ignoring the final cancellation. */
export function chargesOn(billing: Periods, date: DateKey): boolean {
  return paymentsBetween(withoutFinalEnd(billing), date, date).length > 0;
}

/** The price charged on `date`: the latest change in effect by then. */
export function priceOn(prices: PriceChange[], date: DateKey): number {
  let amount = prices[0]?.amount ?? 0;
  for (const change of prices) {
    if (change.effectiveDate <= date) amount = change.amount;
  }
  return amount;
}

/**
 * The price history of a new subscription charging `amount`, or `firstAmount` for its first
 * payment alone (an intro discount, like a domain's first year): the regular price then takes
 * over on the second charge. A single price when there's no discount.
 */
export function startingPrices(
  period: Pick<BillingPeriod, 'start' | 'cycle'>,
  amount: number,
  firstAmount: number | null = null,
  rules: ChargeRules = {}
): PriceChange[] {
  const first: PriceChange = { amount: firstAmount ?? amount, effectiveDate: period.start };
  if (firstAmount === null || firstAmount === amount) return [first];
  return [first, { amount, effectiveDate: paymentDate(period, 1, rules) }];
}

export type Charge = {
  date: DateKey;
  /** What's paid: the price, plus tax when that's added on top. */
  amount: number;
  /** The cycle this charge pays for. */
  cycle: Cycle;
};

/** What's paid for a charge on `date`: the price then, plus tax when it's added on top. */
export function chargedOn(billing: Pick<Billing, 'prices' | 'tax'>, date: DateKey): number {
  return withTax(priceOn(billing.prices, date), billing.tax);
}

/** What a charge on `date` costs and pays for. */
export function chargeOn(billing: Billing, date: DateKey): Charge {
  return { date, amount: chargedOn(billing, date), cycle: cycleOn(billing, date) };
}

/** Every charge from `from` to `to`, both included, oldest first, with what each cost. */
export function chargesBetween(billing: Billing, from: DateKey, to: DateKey): Charge[] {
  return paymentsBetween(billing, from, to).map((date) => chargeOn(billing, date));
}

/** The next charge on or after `from`, or null once cancelled. */
export function nextChargeOnOrAfter(billing: Billing, from: DateKey): Charge | null {
  const date = nextPaymentOnOrAfter(billing, from);
  return date ? chargeOn(billing, date) : null;
}

/**
 * A charge that can land late: some merchants bill around a day rather than on it (the weekend
 * after it, the next business day). It's still counted on its billing day, the earliest it can
 * land, so totals, the chart and reminders stay put; `latest` is the last day it can land.
 */
export type ExpectedCharge = Charge & { latest: DateKey };

/**
 * The most days late a charge can land with `cycle`: less than the shortest gap between charges,
 * so they can't overlap. Renewing early shortens the gap after a period's first charge, and a charge
 * moved off a weekend the gap after it.
 */
export function maxChargeWindowDays(cycle: Cycle, { renewsEarlyDays, businessDays }: ChargeRules = {}): number {
  return Math.max(0, maxRenewsEarlyDays(cycle, businessDays) - earlyDaysFor(cycle, renewsEarlyDays, businessDays));
}

/**
 * The most days ahead `cycle` can renew: less than the cycle, so each renewal comes after the charge
 * before it, even one moved off a weekend.
 */
export function maxRenewsEarlyDays(cycle: Cycle, businessDays = false): number {
  return shortestCycleDays(cycle) - 1 - (movesWeekends(cycle, businessDays) ? WEEKEND_MOVE_DAYS : 0);
}

/** As much of `earlyDays` as `cycle` allows: a plan changed to a shorter cycle renews as early as it can. */
function earlyDaysFor(cycle: Cycle, earlyDays = 0, businessDays = false): number {
  return Math.min(Math.max(earlyDays, 0), maxRenewsEarlyDays(cycle, businessDays));
}

function shortestCycleDays(cycle: Cycle): number {
  return SHORTEST_CYCLE_DAYS[cycle.unit] * cycle.count;
}

const SHORTEST_CYCLE_DAYS: Record<CycleUnit, number> = { day: 1, week: 7, month: 28, year: 365 };

function expected(charge: Charge, windowDays: number): ExpectedCharge {
  return { ...charge, latest: addDays(charge.date, windowDays) };
}

/**
 * The next charge still to come when charges can land up to `windowDays` late: the first whose
 * latest day is on or after `today`, so one due a few days ago that may not have landed yet counts.
 * Charges in `paid` (by billing day) have landed already, so they're skipped.
 */
export function nextExpectedCharge(
  billing: Billing,
  today: DateKey,
  windowDays: number,
  paid: readonly DateKey[] = []
): ExpectedCharge | null {
  let charge = nextChargeOnOrAfter(billing, addDays(today, -windowDays));
  while (charge && paid.includes(charge.date)) charge = nextChargeOnOrAfter(billing, addDays(charge.date, 1));
  return charge && expected(charge, windowDays);
}

/**
 * Every charge that can still land from `from` to `to`, oldest first: as `chargesBetween`, plus ones
 * due earlier that may land late, less the ones in `paid` (by billing day), which have landed.
 */
export function expectedChargesBetween(
  billing: Billing,
  from: DateKey,
  to: DateKey,
  windowDays: number,
  paid: readonly DateKey[] = []
): ExpectedCharge[] {
  return chargesBetween(billing, addDays(from, -windowDays), to)
    .filter((charge) => !paid.includes(charge.date))
    .map((charge) => expected(charge, windowDays));
}

/** Whether the charge billed on `date` may land any day now: today is within its window and it isn't marked paid. */
export function isDueNow(date: DateKey, windowDays: number, today: DateKey, paid: readonly DateKey[] = []): boolean {
  return windowDays > 0 && date <= today && today <= addDays(date, windowDays) && !paid.includes(date);
}

/**
 * Whether the charge billed on `date` has been taken by `today`: its day has come and, for one that
 * can land late, it's been marked paid or its last possible day has passed.
 */
export function hasLanded(date: DateKey, windowDays: number, today: DateKey, paid: readonly DateKey[] = []): boolean {
  return date <= today && !isDueNow(date, windowDays, today, paid);
}

/**
 * The charges taken from `from` up to `today`, oldest first: as `chargesBetween`, less any still due
 * now that hasn't landed (see `hasLanded`). What's been paid so far, for the charge list and "spent".
 */
export function chargesLandedBy(
  billing: Billing,
  from: DateKey,
  today: DateKey,
  windowDays: number,
  paid: readonly DateKey[] = []
): Charge[] {
  return chargesBetween(billing, from, today).filter((charge) => hasLanded(charge.date, windowDays, today, paid));
}

/** Total of `chargesLandedBy`: what's been paid from `from` up to `today`. */
export function spentBy(billing: Billing, from: DateKey, today: DateKey, windowDays: number, paid: readonly DateKey[] = []): number {
  return chargesLandedBy(billing, from, today, windowDays, paid).reduce((sum, charge) => sum + charge.amount, 0);
}

/** Total charged from `from` to `to`, both included. */
export function spentBetween(billing: Billing, from: DateKey, to: DateKey): number {
  return chargesBetween(billing, from, to).reduce((sum, charge) => sum + charge.amount, 0);
}

/**
 * Why a new period can't start on `from`, or null if it can. Resuming needs the last period to have
 * ended by then; a plan change needs `from` after the last period's first charge and before its end.
 */
export function newPeriodProblem(billing: Periods, kind: 'resume' | 'change', from: DateKey): string | null {
  const last = lastPeriod(billing);
  if (kind === 'resume') {
    if (last.end === null) return "It hasn't been cancelled.";
    if (from < last.end) return 'Pick a day on or after it was cancelled.';
    return null;
  }
  if (from <= lastPeriodFirstCharge(billing)) return 'Pick a day after the current plan started.';
  if (last.end !== null && from >= last.end) return 'Pick a day before it ends, or resume it instead.';
  return null;
}

const AVERAGE_DAYS_PER_MONTH = 365.25 / 12;

/** What a price per `cycle` comes to per month on average, in minor units. */
export function monthlyEquivalent(amount: number, cycle: Cycle): number {
  switch (cycle.unit) {
    case 'day':
      return (amount * AVERAGE_DAYS_PER_MONTH) / cycle.count;
    case 'week':
      return (amount * AVERAGE_DAYS_PER_MONTH) / (7 * cycle.count);
    case 'month':
      return amount / cycle.count;
    case 'year':
      return amount / (12 * cycle.count);
  }
}

/** "month", "3 months", "2 weeks", for "every …" or "per …". */
export function formatCycle({ count, unit }: Cycle): string {
  return count === 1 ? unit : `${count} ${unit}s`;
}

/** How late a charge can land: "1 day", "3 days", "a week", "2 weeks". */
export function formatChargeWindow(days: number): string {
  if (days === 7) return 'a week';
  if (days % 7 === 0) return `${days / 7} weeks`;
  return days === 1 ? '1 day' : `${days} days`;
}

/** How far ahead it renews: "30 days early", "a week early". */
export function formatRenewsEarly(days: number): string {
  return `${formatChargeWindow(days)} early`;
}

/** "Monthly", "Yearly", "Every 3 months". */
export function formatCycleAdverb(cycle: Cycle): string {
  if (cycle.count === 1) return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[cycle.unit];
  return `Every ${formatCycle(cycle)}`;
}
