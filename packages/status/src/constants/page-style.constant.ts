import { signUpStyle } from './sign-up-style.constant.js';

/** How many days the uptime bars show. */
const barDays = 90;

/** The classes that place a bar's days, `day-0` to `day-89` and `days-2` to `days-90`. */
const dayClasses = [
  ...Array.from({ length: barDays }, (_, day) => `.day-${day} { --day: ${day}; }`),
  ...Array.from(
    { length: barDays - 1 },
    (_, index) => `.days-${index + 2} { --days: ${index + 2}; }`,
  ),
].join('\n');

/**
 * The public page's own style, loaded after `statusBaseStyle` (F50, look guide §4, §6 and §7).
 *
 * @remarks
 * Taken over from `status.css` of the approved mockups. What a mockup opens by `:target` follows the script's `hidden` here,
 * and the parts that stand in no group have a list of their own.
 */
export const pageStyle = `/* The footer of a short page stands at the foot of the window */
body { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; }
.status-footer { margin-top: auto; }

/* Header */
.status-header { position: relative; z-index: 2; border-bottom: 1px solid var(--status-line); }
.status-header .container { display: flex; align-items: center; gap: var(--status-space-6); min-height: 3.5rem; }
.status-header .status-brand { padding-block: var(--status-space-2); }
.status-nav { display: flex; gap: var(--status-space-1); }
.status-nav a { display: inline-flex; align-items: center; min-height: var(--status-target); padding: 0 var(--status-space-2); color: var(--status-text-muted); font-size: var(--status-size-small); text-decoration: none; transition: color var(--status-ease); }
.status-nav a:hover, .status-nav a[aria-current] { color: var(--status-text); }
.status-nav a[aria-current] { font-weight: 500; }

/* Notices about the page itself: it is old, or written by hand */
.status-notice { border-bottom: 1px solid var(--status-line); background: var(--status-panel); font-size: var(--status-size-small); }
.status-notice[hidden] { display: none; }
.status-notice .container { display: flex; gap: var(--status-space-2); padding-block: var(--status-space-3); }
.status-notice .icon { margin-top: 0.2rem; color: var(--status-degraded); }

/* Headline */
.status-hero { position: relative; isolation: isolate; overflow: clip; padding-block: clamp(2.5rem, 1.5rem + 4vw, 4.5rem) var(--status-space-12); }
.status-hero::before, .status-hero::after { position: absolute; inset: 0; z-index: -1; content: ''; pointer-events: none; }
.status-hero::before { background: radial-gradient(52rem 24rem at 82% -3rem, var(--status-glow), transparent); mask-image: linear-gradient(#000 55%, transparent); }
.status-hero::after { background: radial-gradient(circle, var(--status-dots) 1.2px, transparent 1.7px) 50% 0 / 25px 25px; mask-image: radial-gradient(34rem 19rem at 86% 0, #000, transparent); }
.status-hero h1 { font-family: var(--status-font-title); font-size: var(--status-size-title); font-weight: var(--status-weight-title); line-height: 1.15; letter-spacing: -0.04em; }
.highlight { background: linear-gradient(90deg, var(--status-highlight-from), var(--status-highlight-to)); background-clip: text; color: transparent; }
.status-lede { max-width: 66rem; text-wrap: balance; margin-top: var(--status-space-4); color: var(--status-text-soft); font-size: var(--status-size-lede); line-height: 1.35; letter-spacing: -0.01em; }
.status-lede b { color: var(--status-text); }
.status-facts { display: flex; flex-wrap: wrap; gap: var(--status-space-3) var(--status-space-8); margin-top: var(--status-space-6); font-size: var(--status-size-small); }
.status-facts div { display: flex; align-items: baseline; gap: var(--status-space-2); }
.status-facts dd { font-weight: 500; }
.status-facts dt { color: var(--status-text-muted); }

.is-degraded, .is-partial, .is-major { --status-glow: light-dark(rgb(15 157 110 / 0.08), rgb(15 157 110 / 0.16)); }
.is-degraded { --status-highlight-from: var(--status-degraded); --status-highlight-to: var(--status-degraded); }
.is-partial { --status-highlight-from: var(--status-degraded); --status-highlight-to: var(--status-partial); }
.is-major { --status-highlight-from: var(--status-partial); --status-highlight-to: var(--status-major); }
.is-maintenance, .is-unknown.status-hero, [data-status-when='old'] .highlight { --status-highlight-from: var(--status-text-muted); --status-highlight-to: var(--status-text); }
body:has([data-status-notice='old']:not([hidden])) { --status-highlight-from: var(--status-text-muted); --status-highlight-to: var(--status-text-muted); }

/* Page grid */
.status-main { display: grid; gap: var(--status-space-6); padding-bottom: var(--status-space-16); }

/* Incident and maintenance */
.event-head { padding: var(--status-space-5); }
.event-title { margin-top: var(--status-space-2); font-size: var(--status-size-heading); font-weight: 400; line-height: 1.25; letter-spacing: -0.02em; }
.event-title a { color: inherit; text-decoration: none; }
.event-title a:hover { text-decoration: underline; text-decoration-thickness: 1px; }
.event-when { margin-top: var(--status-space-2); color: var(--status-text-muted); font-size: var(--status-size-small); }
.event-parts { border-block: 1px solid var(--status-line); }
.event-parts li { display: flex; align-items: center; justify-content: space-between; gap: var(--status-space-4); padding: 0.625rem var(--status-space-5); font-size: var(--status-size-small); }
.event-parts li + li { border-top: 1px solid var(--status-line); }

/* An event's own page: its state over its name, and a title over each half of the panel */
.status-hero .state { margin-bottom: var(--status-space-2); }
.event-story .panel-header + .event-parts { border-top: 0; }

/* An open incident takes the whole width: what it is on the left, what was said on the right */
.event-wide > .timeline { border-top: 0; }

/* Parts and uptime */
.part-group + .part-group, .part-list + .part-group, .linked-list + .part-group { border-top: 1px solid var(--status-line); }
.part-group > summary { padding: 0.5rem var(--status-space-5); color: var(--status-text-muted); font-size: var(--status-size-small); }
.part-group > summary:has(small) { padding-block: 0.5rem; }
.part-group > summary h3 { font-size: inherit; font-weight: 400; }
.part-group > summary:has(small) h3 { line-height: 1.25rem; }
.part { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--status-space-2) var(--status-space-4); padding: 0.625rem var(--status-space-5); border-top: 1px solid var(--status-line); }
.panel-header + .part-list > .part:first-child { border-top: 0; }
.part-name { font-size: var(--status-size-small); font-weight: 500; line-height: 1.25rem; }
.part-name small, .part-group > summary small { display: block; color: var(--status-text-muted); font-size: var(--status-size-label); font-weight: 400; }
.part > .figure { grid-area: figure; text-align: right; }
/*
 * Ninety days on whole pixels, so that every bar is the same. Good days are the background; a run of other days is one
 * element. Height tells them apart without colour: good is three quarters, trouble is full, no information is a stub.
 */
.uptime-bars { --bar: 2px; --step: 3px; position: relative; display: block; forced-color-adjust: none; print-color-adjust: exact; width: calc(90 * var(--step) - (var(--step) - var(--bar))); height: 1.5rem; background: repeating-linear-gradient(90deg, var(--status-bar) 0 var(--bar), transparent var(--bar) var(--step)) bottom / 100% 1.125rem no-repeat; }
.uptime-bars i { position: absolute; bottom: 0; left: calc(var(--day) * var(--step)); width: calc(var(--days, 1) * var(--step) - (var(--step) - var(--bar))); height: 100%; background: repeating-linear-gradient(90deg, var(--state-color) 0 var(--bar), transparent var(--bar) var(--step)); }
.uptime-bars .is-unknown { background: repeating-linear-gradient(90deg, var(--status-bar-none) 0 var(--bar), transparent var(--bar) var(--step)) bottom / 100% 0.25rem no-repeat, var(--status-panel); }
.uptime-axis { display: flex; justify-content: space-between; color: var(--status-text-muted); }
.uptime-legend { display: flex; flex-wrap: wrap; gap: var(--status-space-1) var(--status-space-5); }
.uptime-legend li { display: flex; align-items: center; gap: var(--status-space-2); }
.uptime-legend li::before { forced-color-adjust: none; width: 3px; height: 1rem; background: var(--state-color); content: ''; }
.uptime-legend .is-good::before { height: 0.75rem; margin-top: 0.25rem; background: var(--status-bar); }
.uptime-legend .is-unknown::before { height: 0.25rem; margin-top: 0.75rem; background: var(--status-bar-none); }
.uptime-foot { display: grid; gap: var(--status-space-3); }
.uptime-words summary { color: var(--status-text); }
.uptime-words ul { display: grid; gap: var(--status-space-1); padding: var(--status-space-3) 0 var(--status-space-2) 1.375rem; }

.part-with-uptime { grid-template-areas: 'name state' 'bars figure'; }
.part-with-uptime .part-name { grid-area: name; }
.part-with-uptime .state { grid-area: state; justify-self: end; }
.part-with-uptime .uptime-bars, .part-with-uptime .uptime-axis { grid-area: bars; }
.uptime-head { display: none; }

/* Which day a bar stands on, and how many days it covers. Classes, so that no page needs an inline style. */
${dayClasses}

/* A list of other status pages */
.linked-page { grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--status-space-3); }
.linked-page:not(:has(.linked-logo)) { grid-template-columns: minmax(0, 1fr) auto; }
.linked-logo { display: block; width: 1.5rem; height: 1.5rem; border-radius: var(--status-radius); object-fit: contain; }
.linked-page .part-name a { color: var(--status-text); text-decoration: none; }
.linked-page .part-name a:hover { text-decoration: underline; text-decoration-thickness: 1px; }
.group-sum { display: inline-flex; margin-left: auto; }
/* Beside a long name on a small phone the sum takes two lines */
.group-sum .state { white-space: normal; }
.panel-header + .linked-list > .part:first-child { border-top: 0; }
/* What holds only while the page is up to date, and what the script shows in its place */
[data-status-when][hidden] { display: none; }

/* Past events and plans */
.past { display: grid; align-content: start; gap: var(--status-space-1); padding: var(--status-space-4) var(--status-space-5); }
.past + .past { border-top: 1px solid var(--status-line); }
.planned-none { padding-bottom: 0; }
.past-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--status-space-4); }
.past h3 { font-size: var(--status-size-body); line-height: 1.5rem; }
.past h3 a { color: inherit; text-decoration: none; }
.past h3 a:hover { text-decoration: underline; text-decoration-thickness: 1px; }
.past p { color: var(--status-text-muted); font-size: var(--status-size-small); }
.past .state { margin-top: var(--status-space-1); }
.past time { flex: none; color: var(--status-text-muted); }

.past .written :is(ul, ol, blockquote, table) { color: var(--status-text-muted); font-size: var(--status-size-small); }

/* Uptime by month: the figures of a month stand under its name */
.uptime-months { display: grid; grid-auto-columns: 4.5rem; grid-auto-flow: column; text-align: right; }
.uptime-month { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.uptime-month-names { color: var(--status-text-muted); }

/* Get updates */
${signUpStyle}/* For programs that fill every field */
.subscribe-topic { display: none; }
.subscribe-sent { display: none; }
.subscribe-sent:target { display: block; }
.subscribe-failed { display: flex; gap: var(--status-space-2); }
.subscribe-failed[hidden] { display: none; }
.subscribe-failed .icon { flex: none; margin-top: 0.2rem; color: var(--status-degraded); }
/* A browser that does not know this query shows the line too, which does no harm */
@media (scripting: enabled) { .subscribe-without-script { display: none; } }
.feeds { display: flex; flex-wrap: wrap; gap: var(--status-space-1) var(--status-space-5); }
.feeds a { display: inline-flex; align-items: center; gap: var(--status-space-2); min-height: var(--status-target); color: var(--status-text); }

/* Footer */
.status-footer { border-top: 1px solid var(--status-line); color: var(--status-text-muted); font-size: var(--status-size-small); }
.status-footer .container { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--status-space-4) var(--status-space-12); padding-block: var(--status-space-8); }
.status-footer p { max-width: 36rem; }
.status-links { display: flex; flex-wrap: wrap; align-content: start; gap: var(--status-space-2) var(--status-space-5); }
.status-links a { min-height: var(--status-target); color: var(--status-text); text-decoration: none; }
.status-links a:hover { text-decoration: underline; }
.status-links a { display: inline-flex; align-items: center; }
.powered-by { display: inline-flex; align-items: center; gap: 0.375rem; }
.powered-by svg { width: 1rem; height: 1rem; }

/* A title that is a link takes a finger too, without moving a line */
@media (max-width: 47.99rem), (pointer: coarse) {
  .event-title a, .past h3 a { padding-block: 0.75rem; }
  .linked-page .part-name a { padding-block: 0.875rem; }
}

@media (max-width: 47.99rem) {
  .status-header .button { display: none; }
  .status-header .container { flex-wrap: wrap; gap: 0 var(--status-space-3); }
  .status-nav a:last-child { padding-right: 0; }
  .status-hero::after { opacity: 0.4; }
  .event-head, .event-parts li, .part, .part-group > summary, .past { padding-inline: var(--status-space-3); }
  .part-group > summary { padding-block: 0; }
  .part-with-uptime { column-gap: var(--status-space-2); }
  .part-with-months { grid-template-columns: minmax(0, 1fr); }
  .part-with-months .uptime-months { grid-auto-columns: 1fr; text-align: left; }
  .uptime-month { position: static; display: block; width: auto; height: auto; clip-path: none; color: var(--status-text-muted); }
  .uptime-month-names { display: none; }
  /* A long sentence about a page stands above its state, which keeps its whole line */
  .linked-page.has-news { grid-template-areas: 'logo name' '. state'; grid-template-columns: auto minmax(0, 1fr); row-gap: var(--status-space-1); }
  .has-news .linked-logo { grid-area: logo; align-self: start; }
  .has-news .part-name { grid-area: name; }
  .has-news .state { grid-area: state; }
}

/* The line over the parts is the header's own where the dates over the bars are not shown */
@media (max-width: 63.99rem) {
  .uptime-head + .part-list > .part:first-child { border-top: 0; }
}

/* Too narrow for the figures beside three-pixel days */
@media (max-width: 24.3rem) {
  .uptime-bars { --bar: 1px; --step: 2px; }
}

@media (min-width: 64rem) {
  .event-wide { display: grid; grid-template-columns: 24rem minmax(0, 1fr); }
  .event-wide > .event-side { border-right: 1px solid var(--status-line); }
  .event-wide .event-parts { border-bottom: 0; }
  .event-head { padding: var(--status-space-6); }
  .event-parts li, .event-story .panel-header { padding-inline: var(--status-space-6); }
  .uptime-bars { --bar: 3px; --step: 6px; margin-top: -0.375rem; }
  .status-main .columns { align-items: stretch; }
  .status-links { margin-left: auto; }
  .past-panel { display: flex; flex-direction: column; }
  .past-panel > .panel-footer { margin-top: auto; }
  .updates-panel { align-self: start; }
  .part-with-uptime { grid-template-columns: minmax(0, 1fr) 11rem 537px 3.5rem; grid-template-areas: 'name state bars figure'; column-gap: var(--status-space-6); }
  .part-with-uptime .state { justify-self: start; }
  .uptime-head ~ * .part:not(.part-with-uptime) { grid-template-columns: minmax(0, 1fr) 11rem 537px 3.5rem; column-gap: var(--status-space-6); }
  .linked-list { display: grid; grid-template-columns: 1fr 1fr; }
  .linked-list > .part:nth-child(odd):not(:last-child) { border-right: 1px solid var(--status-line); }
  .panel-header + .linked-list > .part:nth-child(2) { border-top: 0; }
  .uptime-head { display: grid; padding-block: var(--status-space-2); border-top: 0; color: var(--status-text-muted); }
}
`;
