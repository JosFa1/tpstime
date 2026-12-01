import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../contexts/ThemeContext';
import ThemeSwitcher from './ThemeSwitcher';
import { christmas, christmasPalettes } from '../theme/christmas';

test('the seasonal upgrade preserves saved custom palettes and their selection', () => {
  localStorage.clear();
  const themes = [{ id: 'my-theme', name: 'My personal theme', vars: { ...christmas, 'color-primary': '#123456' } }];
  localStorage.setItem('themeMode', 'custom');
  localStorage.setItem('savedThemes', JSON.stringify(themes));
  localStorage.setItem('selectedCustomThemeId', 'my-theme');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  expect(screen.getByRole('button', { name: 'Christmas' })).toHaveAttribute('aria-pressed', 'true');
  expect(JSON.parse(localStorage.getItem('savedThemes')!)).toEqual(themes);
  expect(localStorage.getItem('selectedCustomThemeId')).toBe('my-theme');
  fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
  expect(screen.getByLabelText('Theme Name')).toHaveValue('My personal theme');
  expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#123456');
  expect(JSON.parse(localStorage.getItem('savedThemes')!)).toEqual(themes);
});

test('offers Christmas first, applies it once, and remembers a different choice', () => {
  localStorage.clear();
  const view = render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  const modes = screen.getByLabelText('Theme mode');
  expect(Array.from(modes.querySelectorAll('button')).map(button => button.textContent)).toEqual(['Christmas', 'System', 'Light', 'Dark', 'Custom']);
  expect(screen.getByRole('button', { name: 'Christmas' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe(christmas['color-background']);
  fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
  view.unmount();
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Christmas' }));
  expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe(christmas['color-primary']);
});

test('defaults to Classic Christmas and remembers a seasonal palette across modes and reloads', () => {
  localStorage.clear();
  const view = render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  expect(screen.getByRole('button', { name: 'Classic Christmas' })).toHaveAttribute('aria-pressed', 'true');
  for (const palette of christmasPalettes.slice(1)) {
    fireEvent.click(screen.getByRole('button', { name: palette.name }));
    expect(screen.getByRole('button', { name: palette.name })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveAttribute('data-christmas-palette', palette.id);
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe(palette.vars['color-background']);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Light' }));
  expect(document.documentElement).not.toHaveAttribute('data-christmas-palette');
  expect(screen.queryByRole('button', { name: 'Warm & Modern Holiday' })).not.toBeInTheDocument();
  view.unmount();
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Christmas' }));
  expect(screen.getByRole('button', { name: 'Warm & Modern Holiday' })).toHaveAttribute('aria-pressed', 'true');
});

test('offers enabled published themes and applies their actual colors', async () => {
  localStorage.clear();
  const themeColor = document.createElement('meta');
  themeColor.name = 'theme-color';
  document.head.appendChild(themeColor);
  const tokens = { accent: '#00E5FF', background: '#010205', surface: '#090B10', primaryText: '#FFFFFF', secondaryText: '#B8C0CC', border: '#242936', success: '#3DDC97', warning: '#FFD166', error: '#FF5D73' };
  render(<ThemeProvider><ThemeSwitcher themes={[
    { id: 'ultradark', name: 'Ultra Dark', tokens, isEnabled: true, sortOrder: 0 },
    { id: 'disabled', name: 'Disabled theme', tokens, isEnabled: false, sortOrder: 1 },
  ]} /></ThemeProvider>);
  expect(screen.queryByRole('button', { name: 'Disabled theme' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Ultra Dark' }));
  await waitFor(() => expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#010205'));
  expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#00E5FF');
  expect(screen.getByRole('button', { name: 'Ultra Dark' })).toHaveAttribute('aria-pressed', 'true');
  expect(themeColor.content).toBe('#010205');
  themeColor.remove();
});

test('derives supporting colors when main custom colors change and keeps error unchanged', async () => {
  localStorage.clear();
  localStorage.setItem('tpstime-christmas-2026', 'applied');
  localStorage.setItem('themeMode', 'custom');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  const error = document.documentElement.style.getPropertyValue('--color-error');
  fireEvent.change(screen.getByLabelText('Primary'), { target: { value: '#123456' } });
  fireEvent.change(screen.getByLabelText('Surface'), { target: { value: '#000000' } });
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: '#ffffff' } });
  await waitFor(() => expect(document.documentElement.style.getPropertyValue('--color-border')).toBe('#212121'));
  expect(document.documentElement.style.getPropertyValue('--color-text-secondary')).toBe('#ababab');
  expect(document.documentElement.style.getPropertyValue('--color-secondary')).toBe('#123456');
  expect(document.documentElement.style.getPropertyValue('--color-accent')).toBe('#123456');
  expect(document.documentElement.style.getPropertyValue('--color-error')).toBe(error);
  expect(screen.queryByLabelText('Error')).toBeNull();
});

test('derives muted text and borders for the supplied dark palette', async () => {
  localStorage.clear();
  localStorage.setItem('tpstime-christmas-2026', 'applied');
  localStorage.setItem('themeMode', 'custom');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#121212' } });
  fireEvent.change(screen.getByLabelText('Surface'), { target: { value: '#1e1e1e' } });
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: '#e0e0e0' } });
  await waitFor(() => expect(document.documentElement.style.getPropertyValue('--color-text-secondary')).toBe('#a0a0a0'));
  expect(document.documentElement.style.getPropertyValue('--color-border')).toBe('#373737');
});

test('keeps adaptive text readable on both light surfaces', async () => {
  localStorage.clear();
  localStorage.setItem('tpstime-christmas-2026', 'applied');
  localStorage.setItem('themeMode', 'custom');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#ffffff' } });
  fireEvent.change(screen.getByLabelText('Surface'), { target: { value: '#f5f5f5' } });
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: '#212121' } });
  await waitFor(() => expect(document.documentElement.style.getPropertyValue('--color-text-secondary')).toBe('#676767'));
});

test('selects a preset without duplicating it and exposes its selected state', () => {
  localStorage.clear();
  localStorage.setItem('tpstime-christmas-2026', 'applied');
  localStorage.setItem('themeMode', 'custom');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  fireEvent.click(screen.getByText('More themes'));
  const nord = screen.getByRole('button', { name: 'Nord' });
  fireEvent.click(nord);
  expect(nord).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#2E3440');
  const count = JSON.parse(localStorage.getItem('savedThemes')!).length;
  fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
  expect(nord).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(nord);
  expect(nord).toHaveAttribute('aria-pressed', 'true');
  expect(JSON.parse(localStorage.getItem('savedThemes')!)).toHaveLength(count);
});

test('shows clear-all only inside advanced colors and respects confirmation', () => {
  localStorage.clear();
  localStorage.setItem('tpstime-christmas-2026', 'applied');
  localStorage.setItem('themeMode', 'custom');
  render(<ThemeProvider><ThemeSwitcher /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  const count = JSON.parse(localStorage.getItem('savedThemes')!).length;
  expect(screen.getByRole('button', { name: 'Remove all custom themes' })).not.toBeVisible();
  fireEvent.click(screen.getByText('Advanced colors'));
  const clear = screen.getByRole('button', { name: 'Remove all custom themes' });
  expect(clear).toBeVisible();
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    fireEvent.click(clear);
    expect(JSON.parse(localStorage.getItem('savedThemes')!)).toHaveLength(count);
    confirm.mockReturnValue(true);
    fireEvent.click(clear);
    expect(JSON.parse(localStorage.getItem('savedThemes')!)).toHaveLength(count - 1);
    expect(screen.getByLabelText('Theme Name')).toHaveValue('Hay');
  } finally {
    confirm.mockRestore();
  }
});
