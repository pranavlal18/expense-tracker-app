export type KitTokens = {
  ground: string;
  head: string;
  surface: string;
  field: string;
  accent: string;
  pale: string;
  text: string;
  sub: string;
  dim: string;
  rule: string;
  danger: string;
  warn: string;
  // aliases retained from the original KitTheme so existing call sites keep working
  green: string;
  white: string;
  ink: string;
  pill: string;
  blue: string;
};

export type ThemeName = 'light' | 'midnight' | 'warm';

export const themes: Record<ThemeName, KitTokens> = {
  light: {
    ground: '#EAF7F0', head: '#00C4A0', surface: '#FFFFFF', field: '#F1F8F3',
    accent: '#00C4A0', pale: '#D2FFD7', text: '#0E2A22', sub: '#5E7A70',
    dim: '#85908A', rule: '#D9E8E0', danger: '#EF4444', warn: '#B45309',
    green: '#00C4A0', white: '#FFFFFF', ink: '#0E2A22', pill: '#DFF3E8', blue: '#2F6BFF',
  },
  midnight: {
    ground: '#060D07', head: '#0D190E', surface: '#101C12', field: '#16241A',
    accent: '#7FFE8C', pale: '#D2FFD7', text: '#FFFFFF', sub: '#A3BFA5',
    dim: '#6E8C74', rule: '#1F3324', danger: '#FF6B6B', warn: '#F5C56B',
    green: '#7FFE8C', white: '#101C12', ink: '#FFFFFF', pill: '#16241A', blue: '#92FE9D',
  },
  warm: {
    ground: '#F7F4ED', head: '#0F8F7E', surface: '#FFFFFF', field: '#E4F1EC',
    accent: '#0F8F7E', pale: '#DCEFE8', text: '#1E2A26', sub: '#5E6B65',
    dim: '#85908A', rule: '#DDD9CE', danger: '#EF4444', warn: '#9A5B12',
    green: '#0F8F7E', white: '#FFFFFF', ink: '#1E2A26', pill: '#E4F1EC', blue: '#0F8F7E',
  },
};

export const THEME_KEY = '@expense-tracker:theme-v1';
