import { useNavigation } from 'expo-router';
import { use, useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing, type ThemeColor } from '@/constants/theme';

import { LabelWithInfo } from './info';
import { ScrollPosition } from './scroll-view';
import { ThemedText } from './themed-text';

type PageHeaderProps = {
  title: string;
  subtitle?: string;
  /** An explanation behind an ⓘ after the subtitle. */
  info?: string;
  /** Small uppercase line above the title. */
  eyebrow?: string;
  eyebrowColor?: ThemeColor;
  /** Shown to the right of the title, e.g. an icon button. */
  action?: ReactNode;
  /**
   * Repeats the title small in the stack header once it has scrolled out of view, so you still
   * know where you are. Off for tab screens, which have no header.
   */
  titleInHeader?: boolean;
};

/**
 * The screen's navigation, or nothing outside a navigator, e.g. a form rendered on its own in a
 * test. Either way it throws on every render or none, so the hooks inside run in the same order.
 */
function useOptionalNavigation() {
  try {
    return useNavigation();
  } catch {
    return undefined;
  }
}

/**
 * Repeats `title` small in the stack header once the element measured by `onLayout` has scrolled
 * out of view, so you still know where you are.
 */
export function useScrollTitle(title: string, enabled = true) {
  const scroll = use(ScrollPosition);
  const navigation = useOptionalNavigation();
  /** Where the title ends, in the scroll view's content. */
  const titleBottom = useRef(Infinity);

  useEffect(() => {
    if (!scroll || !navigation || !enabled) return;
    let shown = false;
    const unsubscribe = scroll.subscribe((y) => {
      const scrolledPast = y > titleBottom.current;
      if (scrolledPast === shown) return;
      shown = scrolledPast;
      navigation.setOptions({ headerTitle: scrolledPast ? title : undefined });
    });
    return () => {
      unsubscribe();
      if (shown) navigation.setOptions({ headerTitle: undefined });
    };
  }, [scroll, enabled, navigation, title]);

  return ({ nativeEvent: { layout } }: { nativeEvent: { layout: { y: number; height: number } } }) => {
    titleBottom.current = layout.y + layout.height;
  };
}

/** The large in-content title every screen starts with. */
export function PageHeader({
  title,
  subtitle,
  info,
  eyebrow,
  eyebrowColor = 'tint',
  action,
  titleInHeader = true,
}: PageHeaderProps) {
  const onLayout = useScrollTitle(title, titleInHeader);

  return (
    <View style={styles.row} onLayout={onLayout}>
      <View style={styles.text}>
        {eyebrow && (
          <ThemedText type="eyebrow" themeColor={eyebrowColor}>
            {eyebrow}
          </ThemedText>
        )}
        <ThemedText type="title" accessibilityRole="header">
          {title}
        </ThemedText>
        {subtitle && (
          <LabelWithInfo label={title} info={info}>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {subtitle}
            </ThemedText>
          </LabelWithInfo>
        )}
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.three,
    marginBottom: Spacing.one,
  },
  text: {
    flex: 1,
    gap: Spacing.one,
  },
  subtitle: {
    flexShrink: 1,
  },
});
