import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { CATEGORY_INFO, type Category } from '@/constants/categories';

/** The category's icon in a tinted squircle, a subscription's stand-in for a logo. */
export function CategoryBadge({ category, size = 40 }: { category: Category; size?: number }) {
  const { icon, color } = CATEGORY_INFO[category];
  return (
    <View
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          backgroundColor: `${color}20`,
          borderColor: `${color}38`,
        },
      ]}>
      <SymbolView name={icon} size={size * 0.48} tintColor={color} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
    borderWidth: 1,
  },
});
