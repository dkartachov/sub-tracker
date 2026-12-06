/**
 * What the home-screen widget shows, worked out from the subscriptions. Pure, like the Overview it
 * draws from, so the two agree. The widget itself only lays the strings out, and drops the charges
 * whose last day has passed: it's drawn again without the app (by the background refresh, or when
 * the launcher redraws it), so it works out "today" and "in 3 days" for itself from `from` and
 * `until`. That's why it gets weeks of charges rather than the three it shows.
 */
import type { Subscription } from '@/db/subscriptions';
import type { UpcomingWidgetProps } from '@/widgets/upcoming-widget';

import { firstPaymentDate } from './billing';
import { formatMoney, type Currency } from './currency';
import { formatShortDate, formatShortDateRange, type DateKey } from './dates';
import { getOverview, upcomingCharges } from './spending';

/**
 * How far ahead the widget is sent charges. Longer than the Overview's 30 days, so it still has
 * three to show if it goes a few weeks without the app or the background refresh updating it.
 */
export const WIDGET_DAYS = 60;

/** At most this many charges are sent, to keep the stored props small with many subscriptions. */
export const WIDGET_CHARGES_SENT = 30;

export function widgetSnapshot(subs: Subscription[], currency: Currency, today: DateKey): UpcomingWidgetProps {
  const overview = getOverview(subs, today);
  return {
    monthly: formatMoney(Math.round(overview.monthly), currency),
    upcoming: upcomingCharges(subs, today, WIDGET_DAYS)
      .slice(0, WIDGET_CHARGES_SENT)
      .map(({ sub, date, latest, amount }) => {
        // A trial ends on its day, even if the charge it turns into can land later.
        const isTrialEnd = sub.isTrial && date === firstPaymentDate(sub);
        const until = isTrialEnd ? date : latest;
        return {
          name: sub.name,
          amount: formatMoney(amount, currency),
          from: date,
          until,
          date: until === date ? formatShortDate(date, today) : formatShortDateRange(date, until, today),
          isTrialEnd,
        };
      }),
    emptyText: subs.length === 0 ? 'Add your subscriptions in Subtracker.' : 'No charges coming up.',
    staleText: 'Open Subtracker to see your next charges.',
  };
}
