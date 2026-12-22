import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatMoney, useCurrency } from '@/lib/currency';
import { fromDateKey } from '@/lib/dates';
import { haptic } from '@/lib/haptics';
import type { MonthSpending } from '@/lib/spending';

import { ThemedText } from './themed-text';

const PLOT_HEIGHT = 132;
/** Mark specs: a 5px rounded data end, a 3px surface gap between bars and between stacked parts. */
const BAR_RADIUS = 5;
const GAP = 3;

function monthName(month: string, style: 'long' | 'narrow') {
  return fromDateKey(month).toLocaleDateString(undefined, style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'narrow' });
}

/**
 * What was charged per month, one bar each, this month last with the charges still to come (ones
 * due now that may still land included) stacked on top in a lighter shade. Tapping or scrubbing
 * across bars updates the readout above the plot; it starts on this month.
 */
export function SpendingChart({ months }: { months: MonthSpending[] }) {
  const theme = useTheme();
  const currency = useCurrency();
  const [selectedIndex, setSelectedIndex] = useState(months.length - 1);
  const [plotWidth, setPlotWidth] = useState(0);
  const didMount = useRef(false);

  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    haptic.select();
  }, [selectedIndex]);

  const selected = months[selectedIndex] ?? months[months.length - 1];
  const totals = months.map((m) => m.charged + m.scheduled);
  const max = Math.max(...totals, 1);
  const average = Math.round(totals.reduce((sum, v) => sum + v, 0) / Math.max(months.length, 1));
  const hasScheduled = months.some((m) => m.scheduled > 0);
  const money = (minor: number) => formatMoney(minor, currency);

  const selectedTotal = selected.charged + selected.scheduled;
  const delta = selectedTotal - average;

  const panGesture = useMemo(() => {
    const selectAtX = (x: number) => {
      if (plotWidth <= 0 || months.length === 0) return;
      const clamped = Math.max(0, Math.min(months.length - 1, Math.floor((x / plotWidth) * months.length)));
      setSelectedIndex(clamped);
    };
    return Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-8, 8])
      .failOffsetY([-12, 12])
      .onBegin((event) => selectAtX(event.x))
      .onUpdate((event) => selectAtX(event.x));
  }, [plotWidth, months.length]);

  // Both parts and the gap between them share the plot's height, so the tallest bar fits exactly.
  // Each part is at least BAR_RADIUS tall, taken from the other part so the total doesn't grow.
  const heights = ({ charged, scheduled }: MonthSpending) => {
    const both = charged > 0 && scheduled > 0;
    const total = ((charged + scheduled) / max) * (PLOT_HEIGHT - (both ? GAP : 0));
    if (!both) return { charged: charged > 0 ? Math.max(total, BAR_RADIUS) : 0, scheduled: scheduled > 0 ? Math.max(total, BAR_RADIUS) : 0 };
    const chargedHeight = Math.min(Math.max((total * charged) / (charged + scheduled), BAR_RADIUS), Math.max(total - BAR_RADIUS, BAR_RADIUS));
    return { charged: chargedHeight, scheduled: Math.max(total - chargedHeight, BAR_RADIUS) };
  };

  const avgBottom = average > 0 ? Math.min(Math.max((average / max) * PLOT_HEIGHT, 6), PLOT_HEIGHT - 12) : null;

  return (
    <View style={styles.container}>
      <View style={styles.readout} accessibilityLiveRegion="polite">
        <View style={styles.readoutTop}>
          <ThemedText type="small" themeColor="textSecondary">
            {monthName(selected.month, 'long')}
          </ThemedText>
          {average > 0 && delta !== 0 && (
            <View
              style={[
                styles.deltaPill,
                { backgroundColor: delta > 0 ? theme.dangerSoft : theme.positiveSoft },
              ]}>
              <ThemedText
                type="smallBold"
                themeColor={delta > 0 ? 'danger' : 'positive'}
                style={[styles.tabular, styles.deltaText]}>
                {delta > 0 ? '+' : '−'}
                {money(Math.abs(delta))} vs avg
              </ThemedText>
            </View>
          )}
        </View>
        <View style={styles.readoutAmountRow}>
          <ThemedText type="subtitle" style={styles.tabular}>
            {money(selectedTotal)}
          </ThemedText>
          {selected.scheduled > 0 && (
            <ThemedText type="small" themeColor="textSecondary" style={styles.tabular}>
              ({money(selected.scheduled)} due)
            </ThemedText>
          )}
        </View>
      </View>

      <GestureDetector gesture={panGesture}>
        <View
          style={[styles.plot, { borderColor: theme.border }]}
          onLayout={({ nativeEvent }) => setPlotWidth(nativeEvent.layout.width)}>
          {/* Subtle horizontal reference gridlines */}
          <View pointerEvents="none" style={[styles.gridline, { bottom: PLOT_HEIGHT * 0.5, borderColor: theme.borderSubtle }]} />
          <View pointerEvents="none" style={[styles.gridline, { bottom: PLOT_HEIGHT - 1, borderColor: theme.borderSubtle }]} />

          {/* Dashed 12-month average reference line */}
          {avgBottom !== null && (
            <View pointerEvents="none" style={[styles.avgLine, { bottom: avgBottom, borderColor: theme.tint }]} />
          )}

          {months.map((m, i) => {
            const isSelected = i === selectedIndex;
            const height = heights(m);
            const label = `${monthName(m.month, 'long')}: ${money(m.charged)} charged${m.scheduled > 0 ? `, ${money(m.scheduled)} still to charge` : ''}`;
            return (
              <Pressable
                key={m.month}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: isSelected }}
                onPress={() => setSelectedIndex(i)}
                style={styles.column}>
                {m.scheduled > 0 && (
                  <View
                    style={[
                      styles.bar,
                      { height: height.scheduled, backgroundColor: theme.chartScheduled },
                      m.charged > 0 && { marginBottom: GAP },
                      isSelected ? null : styles.dimmed,
                    ]}
                  />
                )}
                {m.charged > 0 && (
                  <View
                    style={[
                      styles.bar,
                      { height: height.charged, backgroundColor: theme.chartCharged },
                      // Only the topmost part gets the rounded end; a lower part is square under the gap.
                      m.scheduled > 0 && styles.squareTop,
                      isSelected ? null : styles.dimmed,
                    ]}
                  />
                )}
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>

      <View style={styles.labels} importantForAccessibility="no-hide-descendants">
        {months.map((m, i) => (
          <ThemedText
            key={m.month}
            type={i === selectedIndex ? 'smallBold' : 'small'}
            themeColor={i === selectedIndex ? 'tint' : 'textSecondary'}
            style={styles.monthLabel}>
            {monthName(m.month, 'narrow')}
          </ThemedText>
        ))}
      </View>

      {(hasScheduled || average > 0) && (
        <View style={styles.legend}>
          {hasScheduled && (
            <>
              <LegendItem color={theme.chartCharged} label="Charged" />
              <LegendItem color={theme.chartScheduled} label="Still to charge" />
            </>
          )}
          {average > 0 && (
            <View style={styles.legendItem}>
              <View style={[styles.dashedSwatch, { borderColor: theme.tint }]} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.tabular}>
                Avg {money(average)}
              </ThemedText>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.twoAndHalf,
  },
  readout: {
    gap: Spacing.one,
  },
  readoutTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  readoutAmountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  deltaPill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
  },
  deltaText: {
    fontSize: 12,
    lineHeight: 16,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  plot: {
    height: PLOT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: GAP,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gridline: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  avgLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    opacity: 0.55,
    zIndex: 3,
  },
  dashedSwatch: {
    width: 12,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
  },
  column: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
    zIndex: 2,
  },
  bar: {
    borderTopLeftRadius: BAR_RADIUS,
    borderTopRightRadius: BAR_RADIUS,
  },
  squareTop: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  dimmed: {
    opacity: 0.45,
  },
  labels: {
    flexDirection: 'row',
    gap: GAP,
  },
  monthLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.three,
    rowGap: Spacing.one,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
});
