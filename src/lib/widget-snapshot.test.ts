import type { Subscription } from '@/db/subscriptions';
import { simpleSubscription, type SimpleSubscription } from '@/test-utils/subscription';

import { WIDGET_CHARGES_SENT, widgetSnapshot } from './widget-snapshot';
import { NO_TAX } from '@/lib/tax';

function sub(overrides: Partial<SimpleSubscription>): Subscription {
  return simpleSubscription({
    id: 1,
    name: 'Netflix',
    category: 'streaming',
    cycle: { count: 1, unit: 'month' },
    firstPaymentDate: '2026-01-10',
    isTrial: false,
    cancelledOn: null,
    reminderDaysBefore: null,
    chargeWindowDays: 0,
    renewsEarlyDays: 0,
    businessDays: false,
    tax: NO_TAX,
    notes: '',
    prices: [{ amount: 1000, effectiveDate: '2026-01-10' }],
    ...overrides,
  });
}

const TODAY = '2026-03-05';

it('sends the monthly total and the coming charges with their days', () => {
  const snapshot = widgetSnapshot(
    [
      sub({ id: 1 }),
      sub({ id: 2, name: 'Gym', isTrial: true, firstPaymentDate: '2026-03-07', prices: [{ amount: 4500, effectiveDate: '2026-03-07' }] }),
    ],
    'EUR',
    TODAY
  );
  expect(snapshot.monthly).toMatch(/55[.,]00/);
  expect(snapshot.upcoming.map((c) => [c.name, c.from, c.isTrialEnd])).toEqual([
    ['Gym', '2026-03-07', true],
    ['Netflix', '2026-03-10', false],
    ['Gym', '2026-04-07', false],
    ['Netflix', '2026-04-10', false],
  ]);
  expect(snapshot.upcoming[1].amount).toMatch(/10[.,]00/);
  expect(snapshot.upcoming[1].date).toMatch(/10/);
});

it('sends weeks of charges, so the widget has some left when it goes without an update', () => {
  const weekly = sub({ cycle: { count: 1, unit: 'week' }, firstPaymentDate: '2026-03-01' });
  const { upcoming } = widgetSnapshot([weekly], 'EUR', TODAY);
  expect(upcoming[0].from).toBe('2026-03-08');
  expect(upcoming.at(-1)!.from).toBe('2026-05-03');
  expect(widgetSnapshot([{ ...weekly, periods: [{ ...weekly.periods[0], cycle: { count: 1, unit: 'day' } }] }], 'EUR', TODAY).upcoming).toHaveLength(
    WIDGET_CHARGES_SENT
  );
});

it('sends the last day a charge billed around a day can land', () => {
  const { upcoming } = widgetSnapshot([sub({ chargeWindowDays: 7, firstPaymentDate: '2026-01-02' })], 'EUR', TODAY);
  expect(upcoming[0]).toMatchObject({ from: '2026-03-02', until: '2026-03-09' });
});

it('says why there is nothing to show', () => {
  expect(widgetSnapshot([], 'EUR', TODAY).emptyText).toMatch(/Add your subscriptions/);
  expect(widgetSnapshot([sub({ cancelledOn: '2026-02-01' })], 'EUR', TODAY).emptyText).toMatch(/No charges/);
});
