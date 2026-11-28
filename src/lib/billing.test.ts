import { addDays } from './dates';
import {
  canMoveWeekends,
  chargeDay,
  chargesBetween,
  chargesLandedBy,
  chargesOn,
  cycleOn,
  endAfterLastDay,
  endsAfter,
  endsMovingWeekends,
  expectedChargesBetween,
  firstPaymentDate,
  formatChargeWindow,
  formatRenewsEarly,
  hasLanded,
  isDueNow,
  maxChargeWindowDays,
  maxRenewsEarlyDays,
  renewedCycleStart,
  nextExpectedCharge,
  newPeriodProblem,
  formatCycleAdverb,
  monthlyEquivalent,
  nextPaymentOnOrAfter,
  paidPeriodEnd,
  paymentsBetween,
  paymentsLeft,
  priceOn,
  scheduledDay,
  spentBetween,
  spentBy,
  startingPrices,
  stoppedSince,
  type Billing,
  type Cycle,
} from './billing';
import { simpleBilling, type SimpleBilling } from '@/test-utils/subscription';

const monthlyPlan: SimpleBilling = {
  firstPaymentDate: '2026-01-31',
  cycle: { count: 1, unit: 'month' },
  cancelledOn: null,
  prices: [{ amount: 999, effectiveDate: '2026-01-31' }],
};
const monthly = simpleBilling(monthlyPlan);
/** The monthly plan with some of it changed. */
const plan = (changes: Partial<SimpleBilling>): Billing => simpleBilling({ ...monthlyPlan, ...changes });

describe('paymentsBetween', () => {
  it('keeps the day of the month, clamped to shorter months', () => {
    expect(paymentsBetween(monthly, '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
  });

  it('finds charges years after the first payment', () => {
    expect(paymentsBetween(monthly, '2040-02-01', '2040-03-31')).toEqual(['2040-02-29', '2040-03-31']);
  });

  it('stops at the cancellation', () => {
    const cancelled = plan({ cancelledOn: '2026-03-31' });
    expect(paymentsBetween(cancelled, '2026-01-01', '2026-12-31')).toEqual(['2026-01-31', '2026-02-28']);
  });

  it('handles multi-week cycles', () => {
    const biweekly = plan({ firstPaymentDate: '2026-01-01', cycle: { count: 2, unit: 'week' } });
    expect(paymentsBetween(biweekly, '2026-01-10', '2026-02-15')).toEqual(['2026-01-15', '2026-01-29', '2026-02-12']);
  });
});

describe('paymentsLeft', () => {
  // A 30-year mortgage paid on the 1st, paid off on Jan 1, 2056.
  const mortgage = plan({ firstPaymentDate: '2026-01-01', cancelledOn: '2056-01-01' });

  it('counts every charge from the next one to the last before it ends', () => {
    const left = paymentsLeft(mortgage, '2026-12-01', '2056-01-01');
    expect(left).toHaveLength(1 + 29 * 12);
    expect(left[0]).toBe('2026-12-01');
    expect(left[left.length - 1]).toBe('2055-12-01');
  });

  it('follows a plan change before the end', () => {
    const refinanced = {
      ...mortgage,
      periods: [
        { start: '2026-01-01', cycle: { count: 1, unit: 'month' as const }, end: '2027-01-15' },
        { start: '2027-01-15', cycle: { count: 1, unit: 'month' as const }, end: '2027-06-15' },
      ],
    };
    expect(paymentsLeft(refinanced, '2026-11-01', '2027-06-15')).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
      '2027-01-15',
      '2027-02-15',
      '2027-03-15',
      '2027-04-15',
      '2027-05-15',
    ]);
  });

  it('has none left once the end is reached', () => {
    expect(paymentsLeft(mortgage, '2056-01-01', '2056-01-01')).toEqual([]);
  });
});

describe('nextPaymentOnOrAfter', () => {
  it('includes a charge on the day itself', () => {
    expect(nextPaymentOnOrAfter(monthly, '2026-02-28')).toBe('2026-02-28');
    expect(nextPaymentOnOrAfter(monthly, '2026-03-01')).toBe('2026-03-31');
  });

  it('is the first payment before it', () => {
    expect(nextPaymentOnOrAfter(monthly, '2025-06-01')).toBe('2026-01-31');
  });

  it('is null once cancelled', () => {
    expect(nextPaymentOnOrAfter(plan({ cancelledOn: '2026-03-01' }), '2026-03-01')).toBeNull();
  });

  it('handles yearly plans across leap days', () => {
    const yearly = plan({ firstPaymentDate: '2024-02-29', cycle: { count: 1, unit: 'year' } });
    expect(nextPaymentOnOrAfter(yearly, '2025-01-01')).toBe('2025-02-28');
    expect(nextPaymentOnOrAfter(yearly, '2028-01-01')).toBe('2028-02-29');
  });
});

describe('prices', () => {
  const raised = plan({
    prices: [
      { amount: 999, effectiveDate: '2026-01-31' },
      { amount: 1299, effectiveDate: '2026-03-15' },
    ],
  });

  it('charges the price in effect on each day', () => {
    expect(priceOn(raised.prices, '2026-02-28')).toBe(999);
    expect(priceOn(raised.prices, '2026-03-15')).toBe(1299);
    expect(spentBetween(raised, '2026-01-01', '2026-04-30')).toBe(999 + 999 + 1299 + 1299);
  });

  it('uses the first price before the first change', () => {
    expect(priceOn(raised.prices, '2020-01-01')).toBe(999);
  });
});

describe('monthlyEquivalent', () => {
  it('spreads longer cycles over the months', () => {
    expect(monthlyEquivalent(12000, { count: 1, unit: 'year' })).toBe(1000);
    expect(monthlyEquivalent(3000, { count: 3, unit: 'month' })).toBe(1000);
    expect(monthlyEquivalent(700, { count: 1, unit: 'week' })).toBeCloseTo(3043.75);
  });
});

it('names cycles', () => {
  expect(formatCycleAdverb({ count: 1, unit: 'month' })).toBe('Monthly');
  expect(formatCycleAdverb({ count: 3, unit: 'month' })).toBe('Every 3 months');
});

describe('paidPeriodEnd', () => {
  it('is the next charge on a day without one', () => {
    expect(paidPeriodEnd(monthly, '2026-02-10')).toBe('2026-02-28');
  });

  it("is the charge after today's on a charge day, so today's is kept", () => {
    expect(paidPeriodEnd(monthly, '2026-02-28')).toBe('2026-03-31');
  });

  it('ignores a cancellation', () => {
    expect(paidPeriodEnd(plan({ cancelledOn: '2026-02-01' }), '2026-02-10')).toBe('2026-02-28');
  });
});

describe('chargesOn', () => {
  it('is true only on charge days, cancellation aside', () => {
    expect(chargesOn(monthly, '2026-02-28')).toBe(true);
    expect(chargesOn(monthly, '2026-02-27')).toBe(false);
    expect(chargesOn(plan({ cancelledOn: '2026-02-28' }), '2026-02-28')).toBe(true);
  });
});

describe('billing periods', () => {
  const month = { count: 1, unit: 'month' } as const;
  const year = { count: 1, unit: 'year' } as const;
  const prices = [{ amount: 1000, effectiveDate: '2026-01-10' }];

  // Cancelled from Mar 10, resumed on May 20.
  const resumed: Billing = {
    periods: [
      { start: '2026-01-10', cycle: month, end: '2026-03-10' },
      { start: '2026-05-20', cycle: month, end: null },
    ],
    prices,
  };

  // Monthly, then yearly from Apr 1.
  const switched: Billing = {
    periods: [
      { start: '2026-01-10', cycle: month, end: '2026-04-01' },
      { start: '2026-04-01', cycle: year, end: null },
    ],
    prices: [...prices, { amount: 10000, effectiveDate: '2026-04-01' }],
  };

  it('charges nothing between a cancellation and a resume', () => {
    expect(paymentsBetween(resumed, '2026-01-01', '2026-07-31')).toEqual([
      '2026-01-10',
      '2026-02-10',
      '2026-05-20',
      '2026-06-20',
      '2026-07-20',
    ]);
    expect(nextPaymentOnOrAfter(resumed, '2026-03-10')).toBe('2026-05-20');
  });

  it('counts from the resume day, not the old one', () => {
    expect(nextPaymentOnOrAfter(resumed, '2027-01-01')).toBe('2027-01-20');
  });

  it('keeps the old cycle for charges before a plan change', () => {
    expect(chargesBetween(switched, '2026-01-01', '2027-12-31')).toEqual([
      { date: '2026-01-10', amount: 1000, cycle: month },
      { date: '2026-02-10', amount: 1000, cycle: month },
      { date: '2026-03-10', amount: 1000, cycle: month },
      { date: '2026-04-01', amount: 10000, cycle: year },
      { date: '2027-04-01', amount: 10000, cycle: year },
    ]);
  });

  it('knows which plan and status each day is in', () => {
    expect(cycleOn(switched, '2026-03-31')).toEqual(month);
    expect(cycleOn(switched, '2026-04-01')).toEqual(year);
    expect(stoppedSince(resumed, '2026-04-01')).toBe('2026-03-10');
    expect(stoppedSince(resumed, '2026-05-20')).toBeNull();
    expect(stoppedSince(switched, '2026-04-01')).toBeNull();
  });

  it('follows a plan change to find when it ends', () => {
    const ending: Billing = { ...switched, periods: [switched.periods[0], { ...switched.periods[1], end: '2027-04-01' }] };
    expect(endsAfter(ending, '2026-02-01')).toBe('2027-04-01');
    expect(endsAfter(switched, '2026-02-01')).toBeNull();
  });

  it('checks where a new period can start', () => {
    expect(newPeriodProblem(resumed, 'resume', '2026-06-01')).toMatch("hasn't been cancelled");
    expect(newPeriodProblem(simpleBilling({ ...monthlyPlan, cancelledOn: '2026-03-01' }), 'resume', '2026-02-01')).toMatch('on or after');
    expect(newPeriodProblem(simpleBilling({ ...monthlyPlan, cancelledOn: '2026-03-01' }), 'resume', '2026-03-01')).toBeNull();
    expect(newPeriodProblem(monthly, 'change', '2026-01-31')).toMatch('after the current plan started');
    expect(newPeriodProblem(monthly, 'change', '2026-06-01')).toBeNull();
  });
});

describe('charges that can land late', () => {
  // Billed from the 16th, landing as late as the 23rd.
  const coffee = plan({ firstPaymentDate: '2025-11-16', prices: [{ amount: 1800, effectiveDate: '2025-11-16' }] });

  it('keeps a charge due a few days ago as still to come until its last day', () => {
    expect(nextExpectedCharge(coffee, '2026-11-20', 7)).toMatchObject({ date: '2026-11-16', latest: '2026-11-23', amount: 1800 });
    expect(nextExpectedCharge(coffee, '2026-11-23', 7)).toMatchObject({ date: '2026-11-16', latest: '2026-11-23' });
    expect(nextExpectedCharge(coffee, '2026-11-24', 7)).toMatchObject({ date: '2026-12-16', latest: '2026-12-23' });
  });

  it('is the next charge on its day without a window', () => {
    expect(nextExpectedCharge(coffee, '2026-11-20', 0)).toMatchObject({ date: '2026-12-16', latest: '2026-12-16' });
  });

  it('lists the ones that may still land along with the ones ahead', () => {
    expect(expectedChargesBetween(coffee, '2026-11-20', '2026-12-31', 7).map((c) => [c.date, c.latest])).toEqual([
      ['2026-11-16', '2026-11-23'],
      ['2026-12-16', '2026-12-23'],
    ]);
  });

  it('skips a charge marked paid, which has landed', () => {
    const paid = ['2026-11-16'];
    expect(nextExpectedCharge(coffee, '2026-11-20', 7, paid)).toMatchObject({ date: '2026-12-16', latest: '2026-12-23' });
    // On its billing day too, if it landed then.
    expect(nextExpectedCharge(coffee, '2026-11-16', 7, paid)).toMatchObject({ date: '2026-12-16' });
    expect(expectedChargesBetween(coffee, '2026-11-20', '2026-12-31', 7, paid).map((c) => c.date)).toEqual(['2026-12-16']);
    expect(spentBetween(coffee, '2026-11-01', '2026-11-30')).toBe(1800);
  });

  it('is due now from its billing day to its last, until marked paid', () => {
    expect(isDueNow('2026-11-16', 7, '2026-11-15')).toBe(false);
    expect(isDueNow('2026-11-16', 7, '2026-11-16')).toBe(true);
    expect(isDueNow('2026-11-16', 7, '2026-11-23')).toBe(true);
    expect(isDueNow('2026-11-16', 7, '2026-11-24')).toBe(false);
    expect(isDueNow('2026-11-16', 7, '2026-11-20', ['2026-11-16'])).toBe(false);
    expect(isDueNow('2026-11-16', 0, '2026-11-16')).toBe(false);
  });

  it('has landed once marked paid or past its last day', () => {
    expect(hasLanded('2026-11-16', 7, '2026-11-15')).toBe(false);
    expect(hasLanded('2026-11-16', 7, '2026-11-20')).toBe(false);
    expect(hasLanded('2026-11-16', 7, '2026-11-20', ['2026-11-16'])).toBe(true);
    expect(hasLanded('2026-11-16', 7, '2026-11-24')).toBe(true);
    expect(hasLanded('2026-11-16', 0, '2026-11-16')).toBe(true);
  });

  it('counts what has been paid so far, leaving out one that may still land', () => {
    expect(chargesLandedBy(coffee, '2026-10-01', '2026-11-20', 7).map((c) => c.date)).toEqual(['2026-10-16']);
    expect(spentBy(coffee, '2026-10-01', '2026-11-20', 7)).toBe(1800);
    expect(spentBy(coffee, '2026-10-01', '2026-11-20', 7, ['2026-11-16'])).toBe(3600);
    expect(spentBy(coffee, '2026-10-01', '2026-11-24', 7)).toBe(3600);
    expect(spentBy(coffee, '2026-10-01', '2026-11-20', 0)).toBe(3600);
  });

  it('still counts each charge on its billing day', () => {
    expect(spentBetween(coffee, '2026-11-01', '2026-11-30')).toBe(1800);
  });

  it('stays shorter than the cycle', () => {
    expect(maxChargeWindowDays({ count: 1, unit: 'month' })).toBe(27);
    expect(maxChargeWindowDays({ count: 1, unit: 'week' })).toBe(6);
    expect(maxChargeWindowDays({ count: 1, unit: 'day' })).toBe(0);
  });

  it('says how late', () => {
    expect([1, 3, 7, 14].map(formatChargeWindow)).toEqual(['1 day', '3 days', 'a week', '2 weeks']);
  });

  it('leaves room for renewing early', () => {
    expect(maxChargeWindowDays({ count: 1, unit: 'year' }, { renewsEarlyDays: 30 })).toBe(334);
    expect(maxChargeWindowDays({ count: 1, unit: 'month' }, { renewsEarlyDays: 30 })).toBe(0);
  });
});

describe('renewing early', () => {
  // A domain bought on Nov 24, 2026, renewed 30 days before each year runs out.
  const domain: Billing = {
    ...plan({
      firstPaymentDate: '2026-11-24',
      cycle: { count: 1, unit: 'year' },
      prices: [{ amount: 1034, effectiveDate: '2026-11-24' }],
    }),
    renewsEarlyDays: 30,
  };

  it('charges on the first payment, then ahead of each cycle', () => {
    expect(paymentsBetween(domain, '2026-01-01', '2029-12-31')).toEqual(['2026-11-24', '2027-10-25', '2028-10-25', '2029-10-25']);
  });

  it('finds the next renewal', () => {
    expect(nextPaymentOnOrAfter(domain, '2026-11-25')).toBe('2027-10-25');
    expect(nextPaymentOnOrAfter(domain, '2027-10-26')).toBe('2028-10-25');
    expect(nextPaymentOnOrAfter(domain, '2040-01-01')).toBe('2040-10-25');
    expect(paidPeriodEnd(domain, '2027-10-25')).toBe('2028-10-25');
  });

  it('says when what each charge renews would begin', () => {
    expect(renewedCycleStart(domain, '2027-10-25')).toBe('2027-11-24');
    expect(renewedCycleStart(domain, '2026-11-24')).toBe('2026-11-24');
  });

  it('starts each period on its day, renewing early after', () => {
    const resumed: Billing = {
      ...domain,
      periods: [
        { start: '2026-11-24', cycle: { count: 1, unit: 'year' }, end: '2027-10-25' },
        { start: '2029-03-01', cycle: { count: 1, unit: 'year' }, end: null },
      ],
    };
    expect(paymentsBetween(resumed, '2026-01-01', '2030-12-31')).toEqual(['2026-11-24', '2029-03-01', '2030-01-30']);
  });

  it('renews as early as a shorter plan allows', () => {
    const monthly: Billing = { ...plan({ firstPaymentDate: '2026-01-31' }), renewsEarlyDays: 30 };
    expect(maxRenewsEarlyDays({ count: 1, unit: 'month' })).toBe(27);
    expect(paymentsBetween(monthly, '2026-01-01', '2026-03-31')).toEqual(['2026-01-31', '2026-02-01', '2026-03-04']);
  });

  it('says how early', () => {
    expect([7, 30].map(formatRenewsEarly)).toEqual(['a week early', '30 days early']);
  });
});

describe('startingPrices', () => {
  const year = { start: '2026-11-24', cycle: { count: 1, unit: 'year' } } as const;

  it('starts the regular price on the second charge after a discounted first payment', () => {
    expect(startingPrices(year, 1200, 800)).toEqual([
      { amount: 800, effectiveDate: '2026-11-24' },
      { amount: 1200, effectiveDate: '2027-11-24' },
    ]);
    expect(startingPrices(year, 1200, 800, { renewsEarlyDays: 30 })[1].effectiveDate).toBe('2027-10-25');
  });

  it('is a single price without a discount', () => {
    expect(startingPrices(year, 1200)).toEqual([{ amount: 1200, effectiveDate: '2026-11-24' }]);
    expect(startingPrices(year, 1200, 1200)).toEqual([{ amount: 1200, effectiveDate: '2026-11-24' }]);
  });
});

describe('business days', () => {
  // Due on the 2nd: May 2, 2026 is a Saturday, Aug 2 a Sunday.
  const mortgage: Billing = {
    ...plan({ firstPaymentDate: '2026-04-02', prices: [{ amount: 200000, effectiveDate: '2026-04-02' }] }),
    businessDays: true,
  };
  const single = (start: string, unit: Cycle['unit'], count = 1): Billing => ({
    ...plan({ firstPaymentDate: start, cycle: { count, unit } }),
    businessDays: true,
  });

  it('moves Saturdays and Sundays to Monday, without drifting', () => {
    expect(paymentsBetween(mortgage, '2026-01-01', '2026-09-30')).toEqual([
      '2026-04-02',
      '2026-05-04',
      '2026-06-02',
      '2026-07-02',
      '2026-08-03',
      '2026-09-02',
    ]);
  });

  it('finds a moved charge from any day around it', () => {
    for (const from of ['2026-04-03', '2026-05-02', '2026-05-03', '2026-05-04']) {
      expect(nextPaymentOnOrAfter(mortgage, from)).toBe('2026-05-04');
      expect(paymentsBetween(mortgage, from, '2026-05-31')).toEqual(['2026-05-04']);
    }
    expect(nextPaymentOnOrAfter(mortgage, '2026-05-05')).toBe('2026-06-02');
    expect(paymentsBetween(mortgage, '2026-05-01', '2026-05-03')).toEqual([]);
    // Long after the start, searches skip ahead.
    expect(nextPaymentOnOrAfter(mortgage, '2036-02-03')).toBe('2036-02-04');
  });

  it('moves the first payment too, except the end of a trial', () => {
    const saturday = single('2026-05-02', 'month');
    expect(firstPaymentDate(saturday)).toBe('2026-05-04');
    expect(firstPaymentDate({ ...saturday, isTrial: true })).toBe('2026-05-02');
    expect(paymentsBetween({ ...saturday, isTrial: true }, '2026-05-01', '2026-08-31')).toEqual([
      '2026-05-02',
      '2026-06-02',
      '2026-07-02',
      '2026-08-03',
    ]);
  });

  it('can move a charge into the next month', () => {
    expect(paymentsBetween(single('2026-01-31', 'month'), '2026-01-01', '2026-04-30')).toEqual([
      '2026-02-02',
      '2026-03-02',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('never puts two charges on one day, and leaves cycles too short for it alone', () => {
    for (let count = 1; count <= 9; count++) {
      const billing = single('2026-01-03', 'day', count);
      const dates = paymentsBetween(billing, '2026-01-01', '2026-12-31');
      expect(new Set(dates).size).toBe(dates.length);
      // Looking a day at a time finds the same ones.
      const found = new Set<string>();
      for (let day = '2026-01-01'; day <= '2026-12-31'; day = addDays(day, 1)) {
        const next = nextPaymentOnOrAfter(billing, day)!;
        if (next <= '2026-12-31') found.add(next);
      }
      expect([...found]).toEqual(dates);
    }
    expect(canMoveWeekends({ count: 2, unit: 'day' })).toBe(false);
    expect(canMoveWeekends({ count: 1, unit: 'week' })).toBe(true);
    expect(maxChargeWindowDays({ count: 1, unit: 'week' }, { businessDays: true })).toBe(4);
  });

  it('tells the scheduled day of a moved charge and back', () => {
    expect(scheduledDay(mortgage, '2026-05-04')).toBe('2026-05-02');
    expect(scheduledDay(mortgage, '2026-06-02')).toBe('2026-06-02');
    expect(scheduledDay(mortgage, '2026-05-11')).toBe('2026-05-11');
    expect(chargeDay(mortgage, '2026-05-02')).toBe('2026-05-04');
    expect(chargeDay(mortgage, '2026-05-09')).toBe('2026-05-09');
    expect(renewedCycleStart(mortgage, '2026-05-04')).toBe('2026-05-04');
  });

  it('renews early from the scheduled day', () => {
    // A year from Jun 1, 2026, 30 days early: Sunday, May 2, 2027.
    const domain: Billing = { ...single('2026-06-01', 'year'), renewsEarlyDays: 30 };
    expect(nextPaymentOnOrAfter(domain, '2026-06-02')).toBe('2027-05-03');
    expect(renewedCycleStart(domain, '2027-05-03')).toBe('2027-06-01');
  });

  it('keeps a last payment moved past the last day', () => {
    expect(endAfterLastDay(mortgage, '2026-05-02')).toBe('2026-05-05');
    expect(endAfterLastDay(mortgage, '2026-05-03')).toBe('2026-05-05');
    expect(endAfterLastDay(mortgage, '2026-05-01')).toBe('2026-05-02');
    const ending = (end: string): Billing => ({ ...mortgage, periods: [{ ...mortgage.periods[0], end }] });
    expect(endsMovingWeekends(ending('2026-05-03'))).toEqual(['2026-05-05']);
    // Cancelled from the Saturday itself, so that charge never counted.
    expect(endsMovingWeekends(ending('2026-05-02'))).toEqual(['2026-05-02']);
  });

  it('costs the price in effect on the day it moves to', () => {
    const raised: Billing = { ...mortgage, prices: [...mortgage.prices, { amount: 210000, effectiveDate: '2026-05-03' }] };
    expect(chargesBetween(raised, '2026-04-01', '2026-05-31').map((c) => c.amount)).toEqual([200000, 210000]);
  });

  it('only changes plan once the moved first charge has come', () => {
    expect(newPeriodProblem(single('2026-05-02', 'month'), 'change', '2026-05-04')).not.toBeNull();
    expect(newPeriodProblem(single('2026-05-02', 'month'), 'change', '2026-05-05')).toBeNull();
  });
});
