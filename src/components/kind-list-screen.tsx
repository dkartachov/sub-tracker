import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CategoryBadge } from '@/components/category-badge';
import { ChipGroup } from '@/components/chip-group';
import { inputStyles } from '@/components/field';
import { Icon } from '@/components/icon';
import { IconButton } from '@/components/icon-button';
import { PressableScale } from '@/components/pressable-scale';
import { Screen } from '@/components/screen';
import { Section } from '@/components/section';
import { SubscriptionRow } from '@/components/subscription-row';
import { ThemedText } from '@/components/themed-text';
import { KIND_WORDS, type Category, type Kind } from '@/constants/categories';
import { Spacing } from '@/constants/theme';
import { useSubscriptions } from '@/db/subscriptions';
import { useTheme } from '@/hooks/use-theme';
import { useToday } from '@/hooks/use-today';
import { formatCycle } from '@/lib/billing';
import { formatMoney, useCurrency } from '@/lib/currency';
import { formatShortDate, formatUpcomingDay, formatUpcomingWindow } from '@/lib/dates';
import {
  arrangeSubscriptions,
  ofKind,
  setSubscriptionSort,
  SUBSCRIPTION_SORTS,
  SUBSCRIPTION_SORT_LABELS,
  useSubscriptionSort,
} from '@/lib/subscription-list';

/** Search only shows up once there's enough to search through. */
const SEARCH_FROM = 6;

const EMPTY_TEXT: Record<Kind, string> = {
  subscription: "You're not tracking any subscriptions yet.",
  bill: 'No bills yet.',
};

const EMPTY_ICONS: Record<Kind, readonly Category[]> = {
  subscription: ['streaming', 'music', 'fitness', 'software'],
  bill: ['housing', 'utilities', 'insurance', 'loans'],
};

/** The Subscriptions tab, or the Bills tab: the running ones of that kind, then the cancelled or ended ones. */
export function KindListScreen({ kind }: { kind: Kind }) {
  const all = useSubscriptions();
  const currency = useCurrency();
  const today = useToday();
  const theme = useTheme();
  const sort = useSubscriptionSort();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const words = KIND_WORDS[kind];
  const isBill = kind === 'bill';

  const add = () => router.push({ pathname: '/subscription/edit', params: { kind } });
  const addButton = <IconButton icon={{ ios: 'plus', android: 'add' }} label={`Add ${words.one}`} onPress={add} />;

  if (all === undefined) return <Screen title={words.many}>{null}</Screen>;

  const subs = ofKind(all, kind);
  // The search only applies while its field is there to see and clear it.
  const activeQuery = subs.length >= SEARCH_FROM ? query : '';
  const { running, cancelled } = arrangeSubscriptions(subs, today, sort, activeQuery);
  const money = (amount: number) => formatMoney(amount, currency);

  return (
    <Screen title={words.many} headerAction={addButton}>
      {subs.length === 0 && (
        <Card style={styles.empty}>
          <View style={styles.emptyIcons}>
            {EMPTY_ICONS[kind].map((category) => (
              <CategoryBadge key={category} category={category} size={42} />
            ))}
          </View>
          <ThemedText themeColor="textSecondary" style={styles.centered}>
            {EMPTY_TEXT[kind]}
          </ThemedText>
          <View style={styles.emptyAction}>
            <Button title={isBill ? 'Add your first bill' : 'Add your first'} onPress={add} />
          </View>
        </Card>
      )}

      {subs.length >= SEARCH_FROM && (
        <View
          style={[
            inputStyles.box,
            styles.searchBox,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: searchFocused ? theme.tint : theme.border,
            },
          ]}>
          <Icon name={{ ios: 'magnifyingglass', android: 'search' }} size={18} color="textSecondary" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search names, notes, categories"
            placeholderTextColor={theme.textSecondary}
            selectionColor={theme.tint}
            accessibilityLabel={`Search ${words.many.toLowerCase()}`}
            returnKeyType="search"
            autoCorrect={false}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {query.length > 0 && (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              pressedScale={0.85}
              onPress={() => setQuery('')}>
              <Icon name={{ ios: 'xmark.circle.fill', android: 'cancel' }} size={18} color="textSecondary" />
            </PressableScale>
          )}
        </View>
      )}
      {subs.length > 1 && (
        <ChipGroup
          options={SUBSCRIPTION_SORTS}
          value={sort}
          onChange={setSubscriptionSort}
          label={(s) => (s === 'next' ? words.next : SUBSCRIPTION_SORT_LABELS[s])}
        />
      )}

      {subs.length > 0 && running.length === 0 && cancelled.length === 0 && (
        <ThemedText themeColor="textSecondary">Nothing matches “{activeQuery.trim()}”.</ThemedText>
      )}

      {running.length > 0 && (
        <Section title={`${isBill ? 'Current' : 'Running'} · ${running.length}`} dividers="inset">
          {running.map(({ sub, next, ends, price, cycle }) => (
            <SubscriptionRow
              key={sub.id}
              sub={sub}
              today={today}
              detail={
                next
                  ? `${next.isTrialEnd ? `Trial ends ${formatUpcomingDay(next.date, today)}` : `${isBill ? 'Due' : 'Renews'} ${formatUpcomingWindow(next.date, next.latest, today)}`}${ends ? `, ends ${formatShortDate(ends, today)}` : ''}`
                  : ends
                    ? `Ends ${formatUpcomingDay(ends, today)}`
                    : ''
              }
              amount={money(price)}
              amountDetail={`per ${formatCycle(cycle)}`}
            />
          ))}
        </Section>
      )}

      {cancelled.length > 0 && (
        <Section title={`${words.cancelled} · ${cancelled.length}`} dividers="inset">
          {cancelled.map(({ sub, next, stopped, price, cycle }) => (
            <SubscriptionRow
              key={sub.id}
              sub={sub}
              today={today}
              detail={
                next
                  ? `${words.cancelled}, resumes ${formatUpcomingWindow(next.date, next.latest, today)}`
                  : `${words.cancelled} ${formatShortDate(stopped!, today)}`
              }
              amount={money(price)}
              amountDetail={`per ${formatCycle(cycle)}`}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  empty: {
    gap: Spacing.three,
    padding: Spacing.four,
    alignItems: 'center',
  },
  emptyIcons: {
    flexDirection: 'row',
    gap: Spacing.twoAndHalf,
  },
  emptyAction: {
    alignSelf: 'stretch',
  },
  centered: {
    textAlign: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 0,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    paddingVertical: Spacing.twoAndHalf,
  },
});
