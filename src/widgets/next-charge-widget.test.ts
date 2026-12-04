/**
 * The small widget's layout, run as the widget runtime gets it (see `src/test-utils/widget-layout.ts`).
 */
import { renderWidgetLayout, widgetCharge as charge, widgetProps as props } from '@/test-utils/widget-layout';

import NextChargeWidget from './next-charge-widget';

jest.mock('expo-widgets', () => jest.requireActual('@/test-utils/widget-layout').widgetsMock());

const render = (...args: [Parameters<typeof renderWidgetLayout>[1], string, ('light' | 'dark')?]) =>
  renderWidgetLayout(NextChargeWidget, ...args);

it('shows the next charge and how soon it is', () => {
  const shown = props([charge({ name: 'Netflix', from: '2026-03-06', amount: '€12.99' }), charge({ name: 'Gym', from: '2026-03-20', date: 'Mar 20' })]);
  expect(render(shown, '2026-03-05')).toEqual(['Netflix', 'Tomorrow · €12.99']);
  expect(render(shown, '2026-03-06', 'dark')).toEqual(['Netflix', 'Today · €12.99']);
  // Without a new snapshot, it moves on once that day has passed.
  expect(render(shown, '2026-03-07')).toEqual(['Gym', 'Mar 20 · €10.00']);
  expect(render(shown, '2026-03-15')).toEqual(['Gym', 'In 5 days · €10.00']);
});

it('says how many more charge on the same day', () => {
  const shown = props([
    charge({ name: 'Netflix', from: '2026-03-06' }),
    charge({ name: 'Spotify', from: '2026-03-06' }),
    charge({ name: 'iCloud', from: '2026-03-06' }),
    charge({ name: 'Gym', from: '2026-03-07' }),
  ]);
  expect(render(shown, '2026-03-05')).toEqual(['Netflix', '+2', 'Tomorrow · €10.00']);
  expect(render(shown, '2026-03-07')).toEqual(['Gym', 'Today · €10.00']);
});

it('counts the charges that may land now together', () => {
  const shown = props([
    charge({ name: 'Coffee', from: '2026-03-02', until: '2026-03-09' }),
    charge({ name: 'Wine club', from: '2026-03-04', until: '2026-03-11' }),
    charge({ name: 'Netflix', from: '2026-03-05' }),
  ]);
  expect(render(shown, '2026-03-05')).toEqual(['Coffee', '+1', 'Due now · €10.00']);
  expect(render(shown, '2026-03-10')).toEqual(['Wine club', 'Due now · €10.00']);
});

it('says when a trial ends', () => {
  const shown = props([charge({ name: 'Gym', from: '2026-03-07', date: 'Mar 7', isTrialEnd: true, amount: '€45.00' })]);
  expect(render(shown, '2026-03-04')).toEqual(['Gym', 'Trial ends in 3 days · €45.00']);
});

it('says why there is nothing to show', () => {
  expect(render(props([]), '2026-03-05')).toEqual(['Nothing coming up.']);
  expect(render(props([charge({ name: 'Old', from: '2026-01-01' })]), '2026-03-05')).toEqual(['Open the app.']);
});
