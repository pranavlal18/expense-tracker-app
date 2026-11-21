import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { THEME_KEY, themes, type KitTokens, type ThemeName } from '@/constants/Themes';
import { resolveInitialTheme } from '@/lib/theme';

type ThemeContextValue = {
  theme: ThemeName;
  tokens: KitTokens;
  setTheme: (name: ThemeName) => void;
  ready: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>('light');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(THEME_KEY);
        const initial = resolveInitialTheme(Appearance.getColorScheme() === 'dark', stored);
        if (active) setThemeState(initial);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  const setTheme = (name: ThemeName) => {
    setThemeState(name);
    void AsyncStorage.setItem(THEME_KEY, name);
  };

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, tokens: themes[theme], setTheme, ready }),
    [theme, ready],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useKit(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useKit must be used inside AppThemeProvider');
  return value;
}
