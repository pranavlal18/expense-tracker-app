import { resolveInitialTheme } from '../lib/theme';

describe('resolveInitialTheme', () => {
  test('uses the stored choice when valid', () => {
    expect(resolveInitialTheme(false, 'midnight')).toBe('midnight');
    expect(resolveInitialTheme(true, 'light')).toBe('light');
    expect(resolveInitialTheme(false, 'warm')).toBe('warm');
  });

  test('falls back to system scheme on first launch', () => {
    expect(resolveInitialTheme(true, null)).toBe('midnight');
    expect(resolveInitialTheme(false, null)).toBe('light');
  });

  test('ignores unknown stored values', () => {
    expect(resolveInitialTheme(false, 'dark')).toBe('light');
  });
});
