/**
 * The home-screen widget: the monthly total and the next few charges.
 *
 * The layout runs in the widget's own JavaScript runtime, not the app's: the `'widget'` directive
 * turns the function into source text at build time. So it can't use hooks, read the database, or
 * reference anything outside its body except the Expo UI components and modifiers, and it's kept
 * free of TypeScript syntax (the types sit on the variable instead). Everything it shows is
 * worked out in the app (`src/lib/widget-snapshot.ts`) and pushed with `updateSnapshot`, except
 * which day it is: Android draws it again without the app (after the background refresh, when
 * the launcher restarts), so it reads the clock each time it's drawn, skips charges that have
 * passed and says "Today", "Tomorrow" or "In 3 days" for the ones that are near.
 *
 * Its name must match the `expo-widgets` entry in `app.json`, which also points `initialLayout` at
 * this file so the widget shows something before the app's first launch.
 */
import { Box, Column, Row, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, padding, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { JSX } from 'react';

export type UpcomingWidgetCharge = {
  name: string;
  amount: string;
  /** The first day it can land (`YYYY-MM-DD`): the widget says "Today", "Tomorrow" or "In 3 days" from it. */
  from: string;
  /** The last day it can land: the widget drops it after this. `from` unless it's charged around a day. */
  until: string;
  /** "Dec 4" or "Nov 16 – 23", shown once it's a week or more away. */
  date: string;
  isTrialEnd: boolean;
};

export type UpcomingWidgetProps = {
  /** "€84.97", the average per month. */
  monthly: string;
  /** The coming charges, soonest first, for weeks ahead. The widget shows the first three it hasn't passed. */
  upcoming: UpcomingWidgetCharge[];
  /** Shown instead of the charges when there are none. */
  emptyText: string;
  /** Shown when every charge it was sent has passed: it's gone too long without an update. */
  staleText: string;
};

const layout: (props: UpcomingWidgetProps, environment: WidgetEnvironment) => JSX.Element = (props, environment) => {
  'widget';
  // The app's palette (`src/constants/theme.ts`), repeated: nothing outside this function is visible here.
  const colors =
    environment.colorScheme === 'dark'
      ? { background: '#1A1B33', text: '#F1F1FA', secondary: '#A3A5C2', tint: '#8B85FF', trial: '#F2A33A' }
      : { background: '#FFFFFF', text: '#14152B', secondary: '#5E6079', tint: '#4F46E5', trial: '#C2700F' };

  // Today, from the clock: Android draws the widget again without the app, sometimes days later.
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const rows = props.upcoming
    .map((row) => {
      // Days from today to its first and last day, in local time, like `daysBetween` in `src/lib/dates.ts`.
      // No destructuring here: Babel would turn it into a helper this runtime doesn't have.
      const days = [row.from, row.until].map((key) => {
        const parts = key.split('-').map(Number);
        return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - todayUtc) / 86400000);
      });
      return { ...row, fromDays: days[0], untilDays: days[1] };
    })
    .filter((row) => row.untilDays >= 0)
    .slice(0, 3)
    .map((row) => {
      const when =
        row.fromDays === 0 ? 'today' : row.fromDays === 1 ? 'tomorrow' : row.fromDays < 7 ? `in ${row.fromDays} days` : row.date;
      // One charged around a day whose first day has passed may land any day now.
      const label =
        row.fromDays < 0 ? 'Due now' : row.isTrialEnd ? `Trial ends ${when}` : when.charAt(0).toUpperCase() + when.slice(1);
      return { ...row, label, near: row.fromDays <= 1 };
    });
  const emptyText = props.upcoming.length > 0 ? props.staleText : props.emptyText;

  return (
    <Column modifiers={[fillMaxSize(), background(colors.background), cornerRadius(20), paddingAll(14)]}>
      <Box modifiers={[fillMaxWidth(), padding(0, 0, 0, 6)]}>
        <Box modifiers={[fillMaxWidth()]} contentAlignment="bottomStart">
          <Text color={colors.secondary} maxLines={1} style={{ fontSize: 13, fontWeight: '600' }}>
            Next charges
          </Text>
        </Box>
        <Box modifiers={[fillMaxWidth()]} contentAlignment="bottomEnd">
          <Text color={colors.tint} maxLines={1} style={{ fontSize: 15, fontWeight: '800' }}>
            {`${props.monthly} / mo`}
          </Text>
        </Box>
      </Box>

      {rows.length === 0 ? (
        <Text color={colors.secondary} style={{ fontSize: 13 }}>
          {emptyText}
        </Text>
      ) : (
        rows.map((row) => (
          <Box key={`${row.name} ${row.from}`} modifiers={[fillMaxWidth(), padding(0, 3, 0, 3)]}>
            <Box modifiers={[fillMaxWidth(), padding(0, 0, 150, 0)]} contentAlignment="centerStart">
              <Text color={colors.text} maxLines={1} overflow="ellipsis" style={{ fontSize: 14, fontWeight: '600' }}>
                {row.name}
              </Text>
            </Box>
            <Box modifiers={[fillMaxWidth()]} contentAlignment="centerEnd">
              <Row verticalAlignment="center">
                <Text
                  color={row.isTrialEnd ? colors.trial : row.near ? colors.tint : colors.secondary}
                  maxLines={1}
                  style={{ fontSize: 13, fontWeight: row.near ? '600' : '400' }}>
                  {row.label}
                </Text>
                <Text color={colors.text} maxLines={1} style={{ fontSize: 14, fontWeight: '700' }} modifiers={[padding(10, 0, 0, 0)]}>
                  {row.amount}
                </Text>
              </Row>
            </Box>
          </Box>
        ))
      )}
    </Column>
  );
};

export default createWidget<UpcomingWidgetProps>('UpcomingWidget', layout, {
  monthly: '—',
  upcoming: [],
  emptyText: 'Open Subtracker to see your next charges.',
  staleText: 'Open Subtracker to see your next charges.',
});
