import { CHRISTMAS_PALETTE_KEY, readThemeMode, christmas } from './christmas';
import { initializeThemeFromSystemPreference } from './initTheme';

beforeEach(() => localStorage.clear());

test('applies Christmas over a previous theme once, then preserves the next choice', () => {
  localStorage.setItem('themeMode', 'dark');
  expect(readThemeMode()).toBe('christmas');
  expect(localStorage.getItem('tpstime-christmas-2026')).toBe('applied');
  localStorage.setItem('themeMode', 'light');
  expect(readThemeMode()).toBe('light');
});

test('initial theme applies the Christmas palette and clears it on a mode change', () => {
  initializeThemeFromSystemPreference();
  expect(document.documentElement).toHaveAttribute('data-theme', 'christmas');
  expect(document.documentElement).toHaveAttribute('data-christmas-palette', 'classic');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe(christmas['color-background']);
  localStorage.setItem(CHRISTMAS_PALETTE_KEY, 'frost');
  initializeThemeFromSystemPreference();
  expect(document.documentElement).toHaveAttribute('data-christmas-palette', 'frost');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#0b1b2b');
  localStorage.setItem('themeMode', 'dark');
  initializeThemeFromSystemPreference();
  expect(document.documentElement).toHaveClass('dark');
  expect(document.documentElement).not.toHaveAttribute('data-christmas-palette');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('');
});
