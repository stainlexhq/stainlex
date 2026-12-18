import { monitorThemeFonts } from './monitor-theme-fonts.constant.js';
import {
  monitorThemeDarkTokens,
  monitorThemeLightTokens,
} from './monitor-theme-tokens.constant.js';

/** One token set as CSS declarations: `--name:value;` for each entry, in the set's order. */
function toDeclarations(tokens: Readonly<Record<string, string>>): string {
  return Object.entries(tokens)
    .map(([name, value]) => `${name}:${value};`)
    .join('');
}

/**
 * The embedded faces: one `@font-face` per typeface, its woff2 inline as a data URI, its copyright and licence named
 * in a comment beside it (SIL OFL 1.1).
 */
const fontFaces = monitorThemeFonts
  .map(
    (font) =>
      `/* ${font.family}: ${font.copyright}. SIL Open Font License 1.1. */` +
      `@font-face{font-family:'${font.family}';font-style:normal;font-weight:400 600;` +
      `src:url(data:font/woff2;base64,${font.woff2Base64}) format('woff2')}`,
  )
  .join('\n');

/**
 * The tokens: light by default, dark under `prefers-color-scheme: dark`, and the page's own derived values (the
 * pass, fail and fail-tint colours of the approved mockups, design §4.11).
 */
const tokenRules = [
  `:root{${toDeclarations(monitorThemeLightTokens)}`,
  '--pass-text:var(--color-link);--pass-mark:var(--color-secondary);--fail:var(--color-danger);',
  '--fail-tint:color-mix(in srgb,var(--color-danger) 5%,var(--color-surface));color-scheme:light}',
  `@media (prefers-color-scheme:dark){:root{${toDeclarations(monitorThemeDarkTokens)}`,
  '--fail-tint:color-mix(in srgb,var(--color-danger) 7%,var(--color-surface));color-scheme:dark}}',
];

/** The page frame: reset, type, the header band on the site's grid, headings, the skip link and the footer. */
const frameRules = [
  '*,*::before,*::after{box-sizing:border-box}',
  'html{-webkit-text-size-adjust:100%}',
  'body{margin:0;background:var(--color-surface);color:var(--color-text);',
  'font:var(--fs-base)/var(--lh-normal) var(--font-sans);font-variant-numeric:tabular-nums}',
  'a{color:var(--color-link);text-underline-offset:.2em}',
  'a:focus-visible,summary:focus-visible{outline:2px solid var(--color-text);outline-offset:2px;border-radius:2px;',
  'box-shadow:0 0 0 5px color-mix(in srgb,var(--color-accent) 45%,transparent)}',
  'code{font-family:var(--font-mono);font-size:.78rem}',
  '.wrap{max-width:var(--container);margin:0 auto;padding:0 var(--gutter)}',
  '.skip{position:absolute;left:-999px;top:0}',
  '.skip:focus{left:var(--space-4);top:var(--space-4);background:var(--color-surface);padding:var(--space-2)}',
  '.top{border-bottom:1px solid var(--color-line);background-color:var(--color-surface-raised);',
  'background-image:linear-gradient(var(--color-line) 1px,transparent 1px),',
  'linear-gradient(90deg,var(--color-line) 1px,transparent 1px);',
  'background-size:var(--grid-cell) var(--grid-cell);background-position:-1px -1px}',
  '.top .wrap{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;',
  'gap:var(--space-2) var(--space-6);padding-top:var(--space-4);padding-bottom:var(--space-4)}',
  '.brand{margin:0;font-weight:var(--fw-semibold);letter-spacing:var(--tracking-title);font-size:var(--fs-lg)}',
  '.brand span{color:var(--color-text-muted);font-weight:var(--fw-regular)}',
  '.top dl{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-6);margin:0;font-size:var(--fs-sm)}',
  '.top dl div{display:flex;gap:var(--space-2)}',
  '.top dt{color:var(--color-text-muted)}.top dd{margin:0}',
  'main.wrap{padding-top:var(--space-10);padding-bottom:var(--space-12)}',
  'h1{font-size:var(--fs-page-title);line-height:var(--lh-snug);letter-spacing:var(--tracking-title);',
  'font-weight:var(--fw-semibold);margin:0 0 var(--space-3)}',
  'h1.failing{color:var(--fail)}',
  'h2{font-size:var(--fs-xl);letter-spacing:var(--tracking-title);font-weight:var(--fw-semibold);',
  'line-height:var(--lh-snug);margin:var(--space-12) 0 var(--space-2)}',
  'h3{font-size:var(--fs-md);font-weight:var(--fw-semibold);margin:var(--space-8) 0 var(--space-2)}',
  '.lede{font-size:var(--fs-md);max-width:var(--container-narrow);margin:0}',
  '.note{color:var(--color-text-muted);font-size:var(--fs-sm);max-width:var(--container-narrow)}',
  '.foot{color:var(--color-text-muted);font-size:var(--fs-xs);padding-bottom:var(--space-8)}',
  '.foot p{margin:0;border-top:1px solid var(--color-line);padding-top:var(--space-4)}',
];

/** Status, always a word with a mark whose shape differs too: a dot for passed, a square for failed, a ring otherwise. */
const statusRules = [
  '.st{display:inline-flex;align-items:center;gap:.4em;font-weight:var(--fw-semibold);font-size:var(--fs-sm);',
  'white-space:nowrap}',
  '.st::before{content:"";width:.6em;height:.6em;flex:none}',
  '.st.pass{color:var(--pass-text)}.st.pass::before{background:var(--pass-mark);border-radius:50%}',
  '.st.fail{color:var(--fail)}.st.fail::before{background:var(--fail)}',
  '.st.muted{color:var(--color-text-muted)}.st.muted::before{border:1.5px solid currentColor;border-radius:50%}',
];

/** Tables, disclosures and preformatted text; a `.stack` table reflows into labelled rows below 640 px. */
const contentRules = [
  '.tbl{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}',
  '.tbl th{font-weight:var(--fw-medium);color:var(--color-text-muted);text-align:left;',
  'padding:var(--space-2) var(--space-3);border-bottom:1px solid var(--color-line-strong);white-space:nowrap;',
  'vertical-align:bottom}',
  '.tbl td,.tbl tbody th{padding:var(--space-3);border-bottom:1px solid var(--color-line);vertical-align:top;',
  'text-align:left}',
  '.tbl .num{text-align:right}',
  '.tbl tbody th{color:var(--color-text);font-weight:var(--fw-semibold)}',
  '.scroll{overflow-x:auto}',
  'details>summary{cursor:pointer;color:var(--color-link);font-size:var(--fs-sm)}',
  'pre{font-family:var(--font-mono);font-size:var(--fs-xs);line-height:1.6;background:var(--color-surface-raised);',
  'border:1px solid var(--color-line);border-radius:var(--radius);padding:var(--space-3);margin:var(--space-2) 0 0;',
  'white-space:pre-wrap;word-break:break-word}',
  '@media (max-width:640px){',
  '.stack thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
  '.stack,.stack tbody,.stack tr,.stack td,.stack tbody th{display:block}',
  '.stack tr{border-bottom:1px solid var(--color-line);padding:var(--space-2) 0}',
  '.stack td,.stack tbody th{border:0;padding:var(--space-1) 0;white-space:normal;text-align:left}',
  '.stack td.num{text-align:left}',
  '.stack td[data-label]::before{content:attr(data-label);display:inline-block;min-width:6.5rem;',
  'color:var(--color-text-muted);font-size:var(--fs-xs)}',
  '}',
];

/**
 * The stainlex theme every monitor HTML page shares (design §4.11, G-27 (a)): the run report (task 1218) and the
 * dashboard (task 1215) put it first in their one inline `<style>`, then add their own rules.
 *
 * @remarks
 * The embedded website fonts, the website's tokens in light and dark, and the shared frame, status marks and tables of
 * the approved mockups (`m17-monitor-ui-mockups-v1`). No `@import`, no external `url(…)`: a page requests nothing.
 * No transition and no animation, as the site's restrained register asks.
 */
export const monitorThemeStyle = [
  fontFaces,
  ...tokenRules,
  ...frameRules,
  ...statusRules,
  ...contentRules,
].join('\n');
