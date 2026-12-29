/**
 * The style the public page and the admin share (F50, look guide §3 and §6): the `--status-*` properties of both themes,
 * and the parts both draw, such as panels, buttons, fields, states and the timeline.
 *
 * @remarks
 * Taken over as it is from `status.css` of the approved mockups. Each side writes its own parts after it. The
 * `@font-face` rules of the two typefaces are not here, because each side has its own addresses for the files.
 */
export const statusBaseStyle = `:root {
  color-scheme: dark;

  /* Surfaces and lines */
  --status-surface: light-dark(#f6f9f7, #0a110d);
  --status-panel: light-dark(#ffffff, #0f1813);
  --status-inset: light-dark(#f0f5f2, #0a110d);
  --status-field: light-dark(#ffffff, #0a110d);
  --status-line: light-dark(#dde6e1, #1f2a24);
  --status-line-strong: light-dark(#c3d0c9, #33433a);
  --status-control-line: light-dark(#7b8d83, #5f7469);

  /* Text */
  --status-text: light-dark(#0e1a14, #e8f2ec);
  --status-text-soft: light-dark(#33443b, #b3c2b9);
  --status-text-muted: light-dark(#51635a, #9aaba1);

  /* Accent: links, ticks and focus */
  --status-accent: light-dark(#0c7552, #34c38f);
  --status-on-accent: light-dark(#ffffff, #0a110d);
  --status-focus: light-dark(#0c7552, #b8f25c);
  --status-button: light-dark(#0e1a14, #e8f2ec);
  --status-on-button: light-dark(#ffffff, #0a110d);

  /* States. In the dark theme the two ambers are steps between the brand's lime and its danger colour. */
  --status-ok: light-dark(#0c7552, #34c38f);
  --status-degraded: light-dark(#7d5a00, #d8c369);
  --status-partial: light-dark(#a3470c, #eda473);
  --status-major: light-dark(#b3261e, #ff8a7a);
  --status-maintenance: light-dark(#33443b, #b3c2b9);
  --status-bar: light-dark(#4a9c7b, #267a5a);
  --status-bar-none: light-dark(#7b8d83, #7b8d83);

  /* The headline: its highlighted words and the light behind it */
  --status-highlight-from: light-dark(#0c7552, #34c38f);
  --status-highlight-to: light-dark(#3f7d10, #b8f25c);
  --status-glow: light-dark(rgb(15 157 110 / 0.12), rgb(15 157 110 / 0.24));
  --status-dots: light-dark(rgb(15 157 110 / 0.28), rgb(52 195 143 / 0.42));

  /* Type */
  --status-font: 'Status Hyphen', 'Host Grotesk', ui-sans-serif, system-ui, sans-serif;
  --status-font-title: var(--status-font);
  --status-font-mono: 'Status Mono Hyphen', 'Martian Mono', ui-monospace, monospace;
  --status-size-title: clamp(1.875rem, 1.183rem + 2.839vw, 3rem);
  --status-size-lede: clamp(1.125rem, 0.894rem + 0.946vw, 1.5rem);
  --status-size-heading: clamp(1.25rem, 1.096rem + 0.631vw, 1.5rem);
  --status-size-body: 1rem;
  --status-size-small: 0.875rem;
  --status-size-label: 0.8125rem;
  --status-size-figure: 0.75rem;
  --status-weight-title: 400;

  /* Space and shape */
  --status-space-1: 0.25rem;
  --status-space-2: 0.5rem;
  --status-space-3: 0.75rem;
  --status-space-4: 1rem;
  --status-space-5: 1.25rem;
  --status-space-6: 1.5rem;
  --status-space-8: 2rem;
  --status-space-12: 3rem;
  --status-space-16: 4rem;
  --status-gutter: clamp(1rem, 0.5rem + 2.5vw, 2rem);
  --status-width: 72rem;
  --status-control: 2.5rem;
  --status-target: 1.75rem;
  --status-radius: 6px;
  --status-radius-panel: 10px;
  --status-ease: 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

[data-theme='light'] { color-scheme: light; }
[data-theme='auto'] { color-scheme: light dark; }

/* Both families draw the hyphen as wide as a dash. These two take over that one character. */
@font-face { font-family: 'Status Hyphen'; src: local('Arial'), local('Helvetica Neue'), local('Roboto'), local('Liberation Sans'); unicode-range: U+002D; }
@font-face { font-family: 'Status Mono Hyphen'; src: local('Consolas'), local('Menlo'), local('Roboto Mono'), local('Liberation Mono'); unicode-range: U+002D; }

/* Base */
*, *::before, *::after { box-sizing: border-box; }
html { background: var(--status-surface); -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  color: var(--status-text);
  font-family: var(--status-font);
  font-size: var(--status-size-body);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
h1, h2, h3, h4, p, ul, ol, dl, dd, fieldset, blockquote { margin: 0; padding: 0; }
h1, h2, h3, h4 { font-weight: 500; text-wrap: balance; }
ul, ol { list-style: none; }
fieldset { min-width: 0; border: 0; }
legend { padding: 0; }
b, strong { font-weight: 500; }
p, dd, li { text-wrap: pretty; }
a { color: var(--status-accent); text-decoration-thickness: 1px; text-underline-offset: 0.2em; }
time, .figure { font-family: var(--status-font-mono); font-size: var(--status-size-figure); font-variant-numeric: tabular-nums; }
::selection { background: var(--status-focus); color: var(--status-surface); }
:focus-visible { outline: 2px solid var(--status-focus); outline-offset: 2px; border-radius: var(--status-radius); }

.hidden-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.skip-link { display: inline-flex; align-items: center; min-height: var(--status-control); position: absolute; top: var(--status-space-2); left: var(--status-space-2); z-index: 9; padding: var(--status-space-2) var(--status-space-4); background: var(--status-button); color: var(--status-on-button); border-radius: var(--status-radius); transform: translateY(-200%); }
.skip-link:focus { transform: none; }
.container { width: 100%; max-width: calc(var(--status-width) + 2 * var(--status-gutter)); margin-inline: auto; padding-inline: var(--status-gutter); }
.muted { color: var(--status-text-muted); }
.small { font-size: var(--status-size-small); }

/* Icons: one line set on a 16 pixel grid */
.icon-sprite { position: absolute; }
.icon { flex: none; width: 1rem; height: 1rem; fill: none; stroke: currentcolor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }

/* A state is a small mark and a word */
.state { display: inline-flex; align-items: center; gap: var(--status-space-2); font-size: var(--status-size-small); line-height: 1.25rem; color: var(--state-color); white-space: nowrap; }
.state-ok { --state-color: var(--status-ok); }
.state-degraded { --state-color: var(--status-degraded); }
.state-partial { --state-color: var(--status-partial); }
.state-major { --state-color: var(--status-major); }
.state-maintenance { --state-color: var(--status-maintenance); }
.state-scheduled, .state-unknown { --state-color: var(--status-text-muted); }
/* Good news steps back: only its mark has a colour. */
.state.state-ok { color: var(--status-text-muted); }
.state.state-ok .icon { color: var(--status-ok); }

/* Buttons */
.button { display: inline-flex; align-items: center; justify-content: center; gap: var(--status-space-2); min-height: var(--status-control); padding: 0 var(--status-space-4); border: 1px solid transparent; border-radius: var(--status-radius); background: var(--status-button); color: var(--status-on-button); font: 500 var(--status-size-small) / 1 var(--status-font); white-space: nowrap; text-decoration: none; cursor: pointer; transition: background-color var(--status-ease), border-color var(--status-ease), color var(--status-ease); }
.button:hover { background: color-mix(in srgb, var(--status-button) 86%, var(--status-accent)); }
.button-secondary { border-color: var(--status-line-strong); background: transparent; color: var(--status-text); }
.button-secondary:hover { border-color: var(--status-text-muted); background: transparent; }
.button-quiet { background: transparent; color: var(--status-text-muted); }
.button-quiet:hover { background: var(--status-inset); color: var(--status-text); }
.button-small { min-height: max(2.25rem, var(--status-target)); padding-inline: var(--status-space-3); }

/* Form controls */
.label { display: block; margin-bottom: var(--status-space-2); font-size: var(--status-size-small); font-weight: 500; }
.input { display: block; width: 100%; height: var(--status-control); padding: 0.5rem 0.75rem; border: 1px solid var(--status-control-line); border-radius: var(--status-radius); background: var(--status-field); color: var(--status-text); font: 400 1rem/1.375rem var(--status-font); transition: border-color var(--status-ease); appearance: none; }
.input:hover { border-color: var(--status-text-muted); }
.input::placeholder { color: var(--status-text-muted); opacity: 1; }
.input:focus-visible { outline-offset: 0; border-color: transparent; }
textarea.input { height: auto; min-height: 6rem; line-height: 1.5; resize: vertical; }
.choice { display: flex; align-items: flex-start; gap: 0.625rem; min-height: var(--status-target); padding-block: calc((var(--status-target) - 1.25rem) / 2); font-size: var(--status-size-small); line-height: 1.25rem; cursor: pointer; }
.choice input { flex: none; width: 1rem; height: 1rem; margin: 0.125rem 0 0; border: 1px solid var(--status-control-line); border-radius: 4px; background: var(--status-field); appearance: none; cursor: pointer; transition: background-color var(--status-ease), border-color var(--status-ease); }
.choice input[type='radio'] { border-radius: 50%; }
.choice:hover input { border-color: var(--status-text-muted); }
.choice input:checked { border-color: var(--status-accent); background: var(--status-accent); }
.choice input:checked::before { display: block; width: 100%; height: 100%; background: var(--status-on-accent); content: ''; mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 7.3 6 9.7l4.6-5.2'/%3E%3C/svg%3E") center / 14px no-repeat; }
.choice input[type='radio']:checked::before { width: 0.375rem; height: 0.375rem; margin: calc(0.3125rem - 1px); border-radius: 50%; mask: none; }

/* Disclosure */
summary { display: flex; align-items: center; min-height: var(--status-target); gap: var(--status-space-2); cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary .icon-chevron { width: 0.875rem; height: 0.875rem; color: var(--status-text-muted); transition: rotate var(--status-ease); }
details[open] > summary .icon-chevron { rotate: 90deg; }

/* Panels */
.panel { border: 1px solid var(--status-line); border-radius: var(--status-radius-panel); background: var(--status-panel); }
.panel-header { display: flex; align-items: center; justify-content: space-between; gap: var(--status-space-4); min-height: 3rem; padding: var(--status-space-2) var(--status-space-5); border-bottom: 1px solid var(--status-line); }
.panel-title { font-size: var(--status-size-body); line-height: 1.5rem; }
.panel-link { display: inline-flex; align-items: center; min-height: var(--status-target); font-size: var(--status-size-small); }
.panel-body { padding: var(--status-space-5); }
.panel-footer { padding: var(--status-space-3) var(--status-space-5); border-top: 1px solid var(--status-line); font-size: var(--status-size-small); color: var(--status-text-muted); }

.status-brand { display: inline-flex; align-items: center; min-height: var(--status-target); gap: var(--status-space-2); margin-right: auto; color: var(--status-text); font-size: 1.125rem; font-weight: 600; letter-spacing: -0.03em; text-decoration: none; white-space: nowrap; }
.status-brand img { display: block; flex: none; width: auto; height: 1.75rem; max-width: 10rem; object-fit: contain; object-position: left; }
.status-name { display: -webkit-box; overflow: hidden; line-height: 1.25; white-space: normal; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.columns { display: grid; gap: var(--status-space-6); align-items: start; }
.columns > * { min-width: 0; }
.stack { display: grid; gap: var(--status-space-6); }

/* Updates, newest first */
.timeline { padding: var(--status-space-5); }
.timeline-item { position: relative; display: grid; grid-template-columns: 1fr auto; gap: var(--status-space-1) var(--status-space-4); padding: 0 0 var(--status-space-6) var(--status-space-6); }
.timeline-item:last-child { padding-bottom: 0; }
.timeline-item::before { position: absolute; top: 0.5rem; left: 0; width: 0.5rem; height: 0.5rem; border: 1.4px solid var(--status-text-muted); border-radius: 50%; background: var(--status-panel); content: ''; }
.timeline-item::after { position: absolute; top: 1.375rem; bottom: -0.125rem; left: calc(0.25rem - 0.5px); width: 1px; background: var(--status-line-strong); content: ''; }
.timeline-item:last-child::after { display: none; }
.timeline-item:first-child::before { border-color: var(--status-text); background: var(--status-text); }
.timeline-state { font-size: var(--status-size-small); font-weight: 500; line-height: 1.5rem; }
.timeline-item time { color: var(--status-text-muted); line-height: 1.5rem; }
.timeline-text { grid-column: 1 / -1; display: grid; gap: var(--status-space-2); max-width: 42rem; color: var(--status-text-muted); }
.timeline-item:first-child .timeline-text { color: var(--status-text); }

/* What the team wrote, in Markdown. Its parts look like the rest of the page, whatever is around them. */
.written { display: grid; gap: var(--status-space-2); min-width: 0; overflow-wrap: anywhere; }
.written > * { min-width: 0; max-width: 42rem; }
.written ul, .written ol { display: grid; gap: var(--status-space-1); padding-left: 1.375rem; }
.written ul { list-style: disc; }
.written ol { list-style: decimal; }
.written li::marker { color: var(--status-text-muted); }
.written :is(h3, h4, h5, h6) { margin-top: var(--status-space-2); color: var(--status-text); font-size: var(--status-size-body); }
.written > :first-child { margin-top: 0; }
.written blockquote { padding-left: var(--status-space-4); border-left: 1px solid var(--status-line-strong); color: var(--status-text-muted); }
.written code { font-family: var(--status-font-mono); font-size: var(--status-size-label); }
.written pre { padding: var(--status-space-3); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-inset); white-space: pre-wrap; }
.written table { justify-self: start; border-collapse: collapse; font-size: var(--status-size-small); }
.written :is(th, td) { padding: var(--status-space-2) var(--status-space-4) var(--status-space-2) 0; border-bottom: 1px solid var(--status-line); font-weight: 400; text-align: left; vertical-align: top; }
.written th { font-weight: 500; }
.written hr { width: 100%; margin: var(--status-space-2) 0; border: 0; border-top: 1px solid var(--status-line); }

/* Fingers need 44 pixels */
@media (max-width: 47.99rem), (pointer: coarse) {
  :root { --status-control: 2.75rem; --status-target: 2.75rem; }
}

@media (max-width: 47.99rem) {
  .panel-header, .panel-body, .panel-footer, .timeline { padding-inline: var(--status-space-3); }
}

@media (min-width: 64rem) {
  .columns { grid-template-columns: minmax(0, 1fr) 22rem; }
  .columns-even { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
  .timeline { padding: var(--status-space-6); }
}

/* Forced colours take every background away, so what is chosen is in the reader's own colour for it */
@media (forced-colors: active) {
  .choice input:checked { border-color: Highlight; background: Highlight; forced-color-adjust: none; }
  .choice input:checked::before { background: HighlightText; }
  nav a[aria-current] { text-decoration: underline; }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; }
}
`;
