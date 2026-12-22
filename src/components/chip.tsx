import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { StyleSheet } from 'react-native';
import { css } from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { haptic } from '@/lib/haptics';

import { PressableScale } from './pressable-scale';
import { ThemedText } from './themed-text';

type ChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Optional leading symbol inside the chip. */
  icon?: { ios: SFSymbol; android: AndroidSymbol };
  /** Color of the leading symbol when unselected; selected chips use `onTint`. */
  iconColor?: string;
  /** One of several that can be selected together, rather than one of a group of options. */
  multiSelect?: boolean;
};

export function Chip({ label, selected, onPress, icon, iconColor, multiSelect }: ChipProps) {
  const theme = useTheme();

  return (
    <PressableScale
      accessibilityRole={multiSelect ? 'checkbox' : 'radio'}
      accessibilityState={multiSelect ? { checked: selected } : { selected }}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={[
        styles.chip,
        cssStyles.fade,
        {
          backgroundColor: selected ? theme.tint : theme.backgroundElement,
          borderColor: selected ? theme.tint : theme.border,
        },
      ]}>
      {icon && <SymbolView name={icon} size={15} tintColor={selected ? theme.onTint : (iconColor ?? theme.textSecondary)} />}
      <ThemedText type="smallBold" themeColor={selected ? 'onTint' : 'text'}>
        {label}
      </ThemedText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    borderRadius: Radius.full,
    borderWidth: 1,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
});

/** Reanimated CSS transitions, which React Native's `StyleSheet.create` doesn't type. */
const cssStyles = css.create({
  // Fades between selected and not, instead of snapping.
  fade: {
    transitionProperty: ['backgroundColor', 'borderColor'],
    transitionDuration: 150,
  },
});
