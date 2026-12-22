import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { DevVariantLabel } from '@/components/dev-variant-label';
import { DialogHost } from '@/components/dialog';
import { ReminderScheduler } from '@/components/reminder-scheduler';
import { StackHeader } from '@/components/stack-header';
import { TaxRateCheck } from '@/components/tax-rate-check';
import { UpdatePrompt } from '@/components/update-prompt';
import { WidgetSync } from '@/components/widget-sync';
import { Colors, DISPLAY_FONT_FACES } from '@/constants/theme';
import { DATABASE_NAME, migrateDbIfNeeded } from '@/db/schema';
import { applySavedThemePreference, useColorScheme } from '@/lib/theme-preference';

applySavedThemePreference();

// Kept up until the fonts load, so titles don't flash in the system font.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // On error the text falls back to the system font rather than blocking the app.
  const [fontsLoaded, fontError] = useFonts(DISPLAY_FONT_FACES);
  const ready = fontsLoaded || fontError !== null;

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SQLiteProvider
        databaseName={DATABASE_NAME}
        onInit={migrateDbIfNeeded}
        options={{ enableChangeListener: true }}>
        <RootNavigator />
      </SQLiteProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Apart from the provider because `SQLiteProvider` ignores new `children` when re-rendered, so
 * anything that can change after launch has to be read in here, below it.
 */
function RootNavigator() {
  const scheme = useColorScheme();
  const colors = Colors[scheme];
  const baseTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;

  const navigationTheme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: colors.tint,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };

  return (
    <>
      <ReminderScheduler />
      <WidgetSync />
      <UpdatePrompt />
      <TaxRateCheck />
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ header: (props) => <StackHeader {...props} /> }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="subscription/[id]" />
          <Stack.Screen name="subscription/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="subscription/price-change" options={{ presentation: 'modal' }} />
          <Stack.Screen name="subscription/cancel" options={{ presentation: 'modal' }} />
          <Stack.Screen name="subscription/plan" options={{ presentation: 'modal' }} />
          {/* Not a modal, because iOS can't show its confirmation dialog over one. */}
          <Stack.Screen name="restore" />
          <Stack.Screen name="privacy-policy" />
          {/* Not a modal either: picking a region can ask whether to update existing subscriptions. */}
          <Stack.Screen name="tax-region" />
        </Stack>
        <DialogHost />
        <DevVariantLabel />
      </ThemeProvider>
    </>
  );
}
