/**
 * The look of the interface: dark (the usual), light, or high contrast.
 *
 * The colors themselves live in src/index.css: each theme swaps the values of
 * the same few color names (panel, ink, line and so on). This file only
 * remembers which theme is on, by setting data-theme on the page's <html>
 * element.
 */

export type Theme = 'dark' | 'light' | 'contrast'

/** The choices as shown on screen, in order. */
export const THEME_CHOICES: readonly (readonly [Theme, string])[] = [
  ['dark', 'Dark'],
  ['light', 'Light'],
  ['contrast', 'High contrast'],
]

export function isTheme(value: unknown): value is Theme {
  return value === 'dark' || value === 'light' || value === 'contrast'
}

/** The page background of each theme, for the browser's own bars (address bar, status bar). */
const BAR_COLOR: Record<Theme, string> = {
  dark: '#11121b',
  light: '#f4f1e8',
  contrast: '#000000',
}

/** Switch the page to a theme. Safe to call as often as needed. */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[theme])
  // Tells the browser which way round its own parts (scrollbars, form fields) should be drawn.
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme === 'light' ? 'light' : 'dark')
}
