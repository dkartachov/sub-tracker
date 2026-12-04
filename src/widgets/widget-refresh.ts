/**
 * Keeps the home-screen widgets up to date while the app isn't open.
 *
 * The widget can't read the database, and Android doesn't redraw it on a schedule of its own, so
 * without this it only changed when the app ran. A background task (WorkManager, through
 * `expo-background-task`) now reads the subscriptions every few hours and sends the widget a new
 * snapshot, even when the app hasn't been opened since the phone restarted. Android decides when
 * it runs: not before `REFRESH_MINUTES`, and later when the battery is low. Between runs the
 * widget still drops the charges that have passed by itself (see `upcoming-widget.tsx`).
 *
 * `defineTask` has to run when the JavaScript bundle loads, before any screen mounts, since a
 * background launch mounts none: the root layout imports this file for that.
 */
import * as BackgroundTask from 'expo-background-task';
import { openDatabaseAsync } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { DATABASE_NAME, SCHEMA_VERSION } from '@/db/schema';
import { getSubscriptions, type Subscription } from '@/db/subscriptions';
import { getCurrency, type Currency } from '@/lib/currency';
import { todayKey, type DateKey } from '@/lib/dates';
import { widgetSnapshot } from '@/lib/widget-snapshot';

import NextChargeWidget from './next-charge-widget';
import UpcomingWidget from './upcoming-widget';

export const WIDGET_REFRESH_TASK = 'widget-refresh';

/** The shortest time between background refreshes. Android often waits longer. */
const REFRESH_MINUTES = 3 * 60;

/**
 * Sends both widgets what to show: the same props, which each lays out its own way. A missing or
 * failing widget mustn't take the app, or the other widget, down with it.
 */
export function pushWidgetSnapshot(subs: Subscription[], currency: Currency, today: DateKey) {
  if (Platform.OS !== 'android') return;
  const snapshot = widgetSnapshot(subs, currency, today);
  for (const widget of [UpcomingWidget, NextChargeWidget]) {
    try {
      widget.updateSnapshot(snapshot);
    } catch (error) {
      console.warn(error);
    }
  }
}

/** Reads the subscriptions on a connection of its own, which it closes, so the app's is left alone if it's open. */
export async function refreshWidget() {
  const db = await openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
  try {
    // Before the app has migrated it after an update, the queries wouldn't match the tables, and
    // migrating here could race the app doing it. The widget keeps what it has until the app runs.
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if (row?.user_version !== SCHEMA_VERSION) return;
    pushWidgetSnapshot(await getSubscriptions(db), getCurrency(), todayKey());
  } finally {
    await db.closeAsync();
  }
}

if (Platform.OS === 'android') {
  TaskManager.defineTask(WIDGET_REFRESH_TASK, async () => {
    try {
      await refreshWidget();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (error) {
      console.warn(error);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/**
 * Schedules the background refresh, unless it already is: Android keeps it across restarts and app
 * updates. Called on every launch, in case it was dropped (by a force stop, say).
 */
export async function registerWidgetRefresh() {
  if (Platform.OS !== 'android') return;
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(WIDGET_REFRESH_TASK)) return;
    await BackgroundTask.registerTaskAsync(WIDGET_REFRESH_TASK, { minimumInterval: REFRESH_MINUTES });
  } catch (error) {
    console.warn(error);
  }
}
