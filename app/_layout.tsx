import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { ExpensesProvider } from '@/context/ExpensesContext';
import { AppThemeProvider, useKit } from '@/context/ThemeContext';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    ...Ionicons.font,
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <AppThemeProvider>
      <RootLayoutNav />
    </AppThemeProvider>
  );
}

function RootLayoutNav() {
  const { theme, tokens: t } = useKit();

  return (
    <ThemeProvider value={theme === 'midnight' ? DarkTheme : DefaultTheme}>
      <ExpensesProvider>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="edit/[id]" options={{ title: 'Edit Expense' }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
          <Stack.Screen
            name="settings"
            options={{
              title: 'Settings',
              headerStyle: { backgroundColor: t.green },
              headerTintColor: t.white,
            }}
          />
          <Stack.Screen
            name="people/index"
            options={{
              title: 'People',
              headerStyle: { backgroundColor: t.head },
              headerTintColor: t.text,
            }}
          />
          <Stack.Screen
            name="people/[id]"
            options={{
              title: 'Person Details',
              headerStyle: { backgroundColor: t.head },
              headerTintColor: t.text,
            }}
          />
        </Stack>
      </ExpensesProvider>
    </ThemeProvider>
  );
}
