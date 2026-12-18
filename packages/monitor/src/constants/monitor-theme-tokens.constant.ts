/*
 * GENERATED from the stainlex website's `app/assets/css/tokens.css` (G-27 (a)). Do not edit by hand: change the
 * website's tokens, then regenerate this file. The website's `sync-stainlex-data` check compares every entry here
 * with the custom property of the same name there (`:root` for the light set, `.dark` for the dark set).
 * Only the tokens the monitor's pages use are copied; a dark entry exists only where the value differs from light.
 */

/** The light theme tokens, the website's `:root` values: applied by default. */
export const monitorThemeLightTokens = {
  '--color-secondary': '#0f9d6e',
  '--color-accent': '#b8f25c',
  '--color-surface': '#ffffff',
  '--color-surface-raised': '#fafbfa',
  '--color-line': '#e9ece9',
  '--color-line-strong': '#d3d9d4',
  '--color-text': '#0e1a14',
  '--color-text-muted': '#56615b',
  '--color-link': '#0a7a55',
  '--color-danger': '#b42318',
  '--font-sans': "'Host Grotesk', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  '--font-mono': "'Martian Mono', ui-monospace, monospace",
  '--fs-2xs': '0.6875rem',
  '--fs-xs': '0.75rem',
  '--fs-sm': '0.875rem',
  '--fs-base': '1rem',
  '--fs-md': '1.125rem',
  '--fs-lg': '1.25rem',
  '--fs-xl': '1.5rem',
  '--fs-page-title': 'clamp(2.25rem, 1.6rem + 2.6vw, 3.25rem)',
  '--lh-snug': '1.15',
  '--lh-normal': '1.55',
  '--tracking-title': '-0.03em',
  '--fw-regular': '400',
  '--fw-medium': '500',
  '--fw-semibold': '600',
  '--space-1': '0.25rem',
  '--space-2': '0.5rem',
  '--space-3': '0.75rem',
  '--space-4': '1rem',
  '--space-6': '1.5rem',
  '--space-8': '2rem',
  '--space-10': '2.5rem',
  '--space-12': '3rem',
  '--container': '72rem',
  '--container-narrow': '46rem',
  '--gutter': 'clamp(1rem, 0.5rem + 2.5vw, 2rem)',
  '--grid-cell': '56px',
  '--radius': '6px',
  '--radius-lg': '10px',
} as const;

/** The dark theme tokens, the website's `.dark` values that differ from light: applied under `prefers-color-scheme: dark`. */
export const monitorThemeDarkTokens = {
  '--color-secondary': '#34c38f',
  '--color-surface': '#0a110d',
  '--color-surface-raised': '#0f1813',
  '--color-line': '#1c2620',
  '--color-line-strong': '#2a3830',
  '--color-text': '#e8f2ec',
  '--color-text-muted': '#9aaba1',
  '--color-link': '#34c38f',
  '--color-danger': '#ff8a7a',
} as const;
