import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSubscriptions } from '@/db/subscriptions';
import { useToday } from '@/hooks/use-today';
import { useCurrency } from '@/lib/currency';
import { pushWidgetSnapshot, registerWidgetRefresh } from '@/widgets/widget-refresh';

/**
 * Keeps the home-screen widget showing the current numbers while the app is open: whenever the
 * subscriptions or the currency change, at midnight, and on leaving the app. While it's closed,
 * the background refresh this schedules takes over (`src/widgets/widget-refresh.ts`). Renders
 * nothing; it sits inside `SQLiteProvider` for the subscriptions.
 */
export function WidgetSync() {
  const subs = useSubscriptions();
  const currency = useCurrency();
  const today = useToday();

  useEffect(() => {
    registerWidgetRefresh();
  }, []);

  useEffect(() => {
    if (subs === undefined) return;
    pushWidgetSnapshot(subs, currency, today);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background') pushWidgetSnapshot(subs, currency, today);
    });
    return () => appState.remove();
  }, [subs, currency, today]);

  return null;
}
