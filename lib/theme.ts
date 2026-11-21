import type { ThemeName } from '@/constants/Themes';

export function resolveInitialTheme(systemDark: boolean, stored: string | null): ThemeName {
  if (stored === 'light' || stored === 'midnight' || stored === 'warm') return stored;
  return systemDark ? 'midnight' : 'light';
}
