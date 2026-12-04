/**
 * Runs the widget's layout the way the widget's own runtime does: as the source text the
 * `'widget'` directive turns it into, with nothing in scope but the JSX functions, the Expo UI
 * components and modifiers. A reference to anything else (a Babel helper, an import) fails here
 * as it would on the home screen.
 */
import { widgetSnapshot } from '@/lib/widget-snapshot';
import { NO_TAX } from '@/lib/tax';
import { simpleSubscription } from '@/test-utils/subscription';

import type { UpcomingWidgetCharge, UpcomingWidgetProps } from './upcoming-widget';

jest.mock('expo-widgets', () => ({
  createWidget: (_name: string, layout: unknown, initialProps: unknown) => ({ layout, initialProps }),
}));

const COMPONENTS = ['Box', 'Column', 'Row', 'Text'];
const MODIFIERS = ['background', 'cornerRadius', 'fillMaxSize', 'fillMaxWidth', 'padding', 'paddingAll'];

type Element = { type: string; props: { children?: unknown; color?: string } };

function layoutSource(): string {
  return (jest.requireActual('./upcoming-widget') as { default: { layout: string } }).default.layout;
}

/** The texts the widget shows on `day`, top to bottom. */
function render(props: UpcomingWidgetProps, day: string, colorScheme: 'light' | 'dark' = 'light'): string[] {
  jest.useFakeTimers({ now: new Date(`${day}T12:00:00`) });
  try {
    const jsx = (type: string, elementProps: Element['props']): Element => ({ type, props: elementProps });
    const layout = new Function('_jsx', '_jsxs', ...COMPONENTS, ...MODIFIERS, `return (${layoutSource()});`)(
      jsx,
      jsx,
      ...COMPONENTS,
      ...MODIFIERS.map((name) => () => name)
    );
    return texts(layout(props, { colorScheme }));
  } finally {
    jest.useRealTimers();
  }
}

function texts(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === 'object' && 'props' in node) {
    const { type, props } = node as Element;
    if (type === 'Text') return [String(props.children)];
    return texts(props.children);
  }
  return [];
}

function charge(overrides: Partial<UpcomingWidgetCharge> & Pick<UpcomingWidgetCharge, 'name' | 'from'>): UpcomingWidgetCharge {
  return { amount: '€10.00', until: overrides.from, date: overrides.from, isTrialEnd: false, ...overrides };
}

function props(upcoming: UpcomingWidgetCharge[]): UpcomingWidgetProps {
  return { monthly: '€55.00', upcoming, emptyText: 'Nothing coming up.', staleText: 'Open the app.' };
}

/** The when column: every row is name, when, amount after the two header texts. */
const whens = (shown: string[]) => shown.slice(2).filter((_, i) => i % 3 === 1);
const names = (shown: string[]) => shown.slice(2).filter((_, i) => i % 3 === 0);

it('says how soon the next three charges are, from the day it is drawn', () => {
  const shown = props([
    charge({ name: 'Past', from: '2026-03-04' }),
    charge({ name: 'Netflix', from: '2026-03-05' }),
    charge({ name: 'Gym', from: '2026-03-06' }),
    charge({ name: 'Spotify', from: '2026-03-08' }),
    charge({ name: 'Domain', from: '2026-03-20', date: 'Mar 20' }),
  ]);
  expect(render(shown, '2026-03-05').slice(0, 2)).toEqual(['Next charges', '€55.00 / mo']);
  expect(names(render(shown, '2026-03-05'))).toEqual(['Netflix', 'Gym', 'Spotify']);
  expect(whens(render(shown, '2026-03-05'))).toEqual(['Today', 'Tomorrow', 'In 3 days']);
  // Days later, without a new snapshot, the ones that passed are gone.
  expect(names(render(shown, '2026-03-07'))).toEqual(['Spotify', 'Domain']);
  expect(whens(render(shown, '2026-03-07'))).toEqual(['Tomorrow', 'Mar 20']);
});

it('keeps a charge billed around a day until its last day', () => {
  const shown = props([charge({ name: 'Coffee', from: '2026-03-02', until: '2026-03-09', date: 'Mar 2 – 9' })]);
  expect(whens(render(shown, '2026-03-01'))).toEqual(['Tomorrow']);
  expect(whens(render(shown, '2026-03-05'))).toEqual(['Due now']);
  expect(render(shown, '2026-03-10')).toContain('Open the app.');
});

it('says when a trial ends', () => {
  const shown = props([charge({ name: 'Gym', from: '2026-03-07', date: 'Mar 7', isTrialEnd: true })]);
  expect(whens(render(shown, '2026-03-07'))).toEqual(['Trial ends today']);
  expect(whens(render(shown, '2026-03-04'))).toEqual(['Trial ends in 3 days']);
  expect(whens(render(shown, '2026-02-20'))).toEqual(['Trial ends Mar 7']);
});

it('says why there is nothing to show', () => {
  expect(render(props([]), '2026-03-05')).toContain('Nothing coming up.');
  expect(render(props([charge({ name: 'Old', from: '2026-01-01' })]), '2026-03-05')).toContain('Open the app.');
});

it('draws what the app sends, in light and dark', () => {
  const netflix = simpleSubscription({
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
  });
  const snapshot = widgetSnapshot([netflix], 'EUR', '2026-03-05');
  expect(whens(render(snapshot, '2026-03-09', 'dark'))).toEqual(['Tomorrow', expect.stringMatching(/Apr/)]);
  // A month on, it moves on to the next ones.
  expect(whens(render(snapshot, '2026-04-08'))[0]).toBe('In 2 days');
});
