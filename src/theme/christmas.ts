import type { ThemeMode, ThemeVars } from '../contexts/ThemeContext';

export const christmas: ThemeVars = {
  'color-primary': '#ffe0a0',
  'color-secondary': '#eb9eaf',
  'color-accent': '#f6efe2',
  'color-background': '#153924',
  'color-surface': '#224a31',
  'color-text': '#f6efe2',
  'color-text-secondary': '#d3e5da',
  'color-border': '#668b78',
  'color-error': '#ffa9b8',
  'color-warning': '#ffe0a0',
  'color-success': '#a5e3b5',
};

export const christmasPalettes = [
  {
    id: 'classic',
    name: 'Classic Christmas',
    swatches: ['#165B33', '#146B3A', '#BB2528', '#D4AF37', '#F6EFE2'],
    vars: christmas,
  },
  {
    id: 'frost',
    name: 'Winter Night & Frost',
    swatches: ['#0B1B2B', '#0A1040', '#1A0A5C', '#C0C8D8', '#F5F8FF'],
    vars: {
      'color-primary': '#d4e1f6',
      'color-secondary': '#a5b8ed',
      'color-accent': '#dce8ff',
      'color-background': '#0b1b2b',
      'color-surface': '#182b44',
      'color-text': '#f5f8ff',
      'color-text-secondary': '#c0c8d8',
      'color-border': '#667fa1',
      'color-error': '#ffadb9',
      'color-warning': '#f4d694',
      'color-success': '#a5decf',
    },
  },
  {
    id: 'warm',
    name: 'Warm & Modern Holiday',
    swatches: ['#7A2E22', '#A85434', '#D7B25F', '#F0E2CC'],
    vars: {
      'color-primary': '#f5d696',
      'color-secondary': '#ebaa8a',
      'color-accent': '#f2caa8',
      'color-background': '#3b251d',
      'color-surface': '#523329',
      'color-text': '#f0e2cc',
      'color-text-secondary': '#e5cbb4',
      'color-border': '#ae8169',
      'color-error': '#ffb2a2',
      'color-warning': '#f5d696',
      'color-success': '#bad9a6',
    },
  },
] as const satisfies readonly { id: string; name: string; swatches: readonly string[]; vars: ThemeVars }[];

export type ChristmasPalette = typeof christmasPalettes[number];
export const CHRISTMAS_PALETTE_KEY = 'tpstime-christmas-palette';

export function readChristmasPalette(): ChristmasPalette {
  const saved = localStorage.getItem(CHRISTMAS_PALETTE_KEY);
  return christmasPalettes.find(palette => palette.id === saved) ?? christmasPalettes[0];
}

export function readThemeMode(): ThemeMode {
  // Apply the seasonal update once, then keep the user's next choice.
  if (!localStorage.getItem('tpstime-christmas-2026')) {
    localStorage.setItem('themeMode', 'christmas');
    localStorage.setItem('tpstime-christmas-2026', 'applied');
  }
  const saved = localStorage.getItem('themeMode');
  return saved === 'christmas' || saved === 'light' || saved === 'dark' || saved === 'custom' ? saved : 'system';
}
