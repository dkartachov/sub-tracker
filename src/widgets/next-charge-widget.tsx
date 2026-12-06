/**
 * The small home-screen widget: the next charge, and "+2" when two more land on the same day.
 *
 * Like `upcoming-widget.tsx`, the layout runs in the widget's own JavaScript runtime: the
 * `'widget'` directive turns it into source text, so it can only use what's inside its body and
 * the Expo UI components and modifiers, with no TypeScript syntax and no array destructuring (Babel
 * would turn that into a helper the runtime doesn't have). It's sent the same props as the larger
 * widget and reads the clock when drawn, so it moves on to the next charge without the app.
 *
 * Its name must match the `expo-widgets` entry in `app.json`.
 */
import { Box, Column, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, padding, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { JSX } from 'react';

import type { UpcomingWidgetProps } from './upcoming-widget';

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
  const coming = props.upcoming
    .map((row) => {
      // Days from today to its first and last day, in local time, like `daysBetween` in `src/lib/dates.ts`.
      const days = [row.from, row.until].map((key) => {
        const parts = key.split('-').map(Number);
        return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - todayUtc) / 86400000);
      });
      return { ...row, fromDays: days[0], untilDays: days[1] };
    })
    .filter((row) => row.untilDays >= 0);

  const next = coming[0];
  const container = [fillMaxSize(), background(colors.background), cornerRadius(20), paddingAll(12)];

  if (next === undefined) {
    return (
      <Box modifiers={container} contentAlignment="centerStart">
        <Text color={colors.secondary} maxLines={2} style={{ fontSize: 13 }}>
          {props.upcoming.length > 0 ? props.staleText : props.emptyText}
        </Text>
      </Box>
    );
  }

  // The others on its day. Ones charged around a day that may land now all count as due now.
  const more = coming.filter((row) => (next.fromDays < 0 ? row.fromDays < 0 : row.from === next.from)).length - 1;
  const when =
    next.fromDays === 0 ? 'today' : next.fromDays === 1 ? 'tomorrow' : next.fromDays < 7 ? `in ${next.fromDays} days` : next.date;
  const label = next.fromDays < 0 ? 'Due now' : next.isTrialEnd ? `Trial ends ${when}` : when.charAt(0).toUpperCase() + when.slice(1);
  const near = next.fromDays <= 1;

  return (
    <Box modifiers={container} contentAlignment="centerStart">
      <Column modifiers={[fillMaxWidth()]}>
        <Box modifiers={[fillMaxWidth()]}>
          {/* Room on the right for the "+2", so a long name ends in "…" before it. */}
          <Box modifiers={[fillMaxWidth(), padding(0, 0, more > 0 ? 30 : 0, 0)]} contentAlignment="centerStart">
            <Text color={colors.text} maxLines={1} overflow="ellipsis" style={{ fontSize: 15, fontWeight: '700' }}>
              {next.name}
            </Text>
          </Box>
          {more > 0 ? (
            <Box modifiers={[fillMaxWidth()]} contentAlignment="centerEnd">
              <Text color={colors.tint} maxLines={1} style={{ fontSize: 14, fontWeight: '800' }}>
                {`+${more}`}
              </Text>
            </Box>
          ) : null}
        </Box>
        <Text
          color={next.isTrialEnd ? colors.trial : near ? colors.tint : colors.secondary}
          maxLines={1}
          overflow="ellipsis"
          style={{ fontSize: 13, fontWeight: near ? '600' : '400' }}>
          {`${label} · ${next.amount}`}
        </Text>
      </Column>
    </Box>
  );
};

export default createWidget<UpcomingWidgetProps>('NextChargeWidget', layout, {
  monthly: '—',
  upcoming: [],
  emptyText: 'Open Subtracker to see your next charge.',
  staleText: 'Open Subtracker to see your next charge.',
});
