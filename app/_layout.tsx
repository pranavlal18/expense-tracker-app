import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { useColorScheme } from '@/components/useColorScheme';
import { ExpensesProvider } from '@/context/ExpensesContext';
import { Kit } from '@/constants/KitTheme';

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

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <ExpensesProvider>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="edit/[id]" options={{ title: 'Edit Expense' }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
          <Stack.Screen
            name="settings"
            options={{
              title: 'Settings',
              headerStyle: { backgroundColor: Kit.green },
              headerTintColor: Kit.white,
            }}
          />
          <Stack.Screen
            name="people/index"
            options={{
              title: 'People',
              headerStyle: { backgroundColor: '#10B8A0' },
              headerTintColor: '#fff',
            }}
          />
          <Stack.Screen
            name="people/[id]"
            options={{
              title: 'Person Details',
              headerStyle: { backgroundColor: '#10B8A0' },
              headerTintColor: '#fff',
            }}
          />
        </Stack>
      </ExpensesProvider>
    </ThemeProvider>
  );
}
