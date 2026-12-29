import { PageTheme } from '../enums/page-theme.enum.js';

/** A theme with one look; `auto` is either of them. */
export type FixedPageTheme = Exclude<PageTheme, PageTheme.auto>;

/**
 * What a link of the page can stand on in each theme: `--status-surface`, `--status-panel` and `--status-inset` of the shared
 * style.
 */
export const accentBackgrounds: Record<FixedPageTheme, readonly string[]> = {
  [PageTheme.light]: ['#f6f9f7', '#ffffff', '#f0f5f2'],
  [PageTheme.dark]: ['#0a110d', '#0f1813'],
};
