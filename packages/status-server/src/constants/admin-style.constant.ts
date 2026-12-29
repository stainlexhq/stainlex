import { checkPanelStyle } from './check-panel-style.constant.js';

/**
 * The admin's own style, loaded after `statusBaseStyle` (F50, look guide §4 and §6): the menu, page heads, rows, form
 * fields and the sign-in door.
 *
 * @remarks
 * Taken over from `admin.css` of the approved mockups. Two things differ: the mockups' `.view` and `.views` are gone, with
 * `.admin-content` for the width, and the menu styles a button too, since a link must not end a session. `.door-next` is
 * the link of the page that leads on to a sign-in provider; it has the room of a form.
 */
export const adminStyle = `/* The admin: the same properties and parts as status.css, calmer and denser. No light, no dots. */
.admin { display: grid; min-height: 100vh; grid-template-rows: auto 1fr; }
.admin-bar { display: flex; align-items: center; justify-content: space-between; min-height: 3.5rem; padding-inline: var(--status-space-4); border-bottom: 1px solid var(--status-line); }
.admin-bar .status-brand { flex: 1; flex-wrap: wrap; min-width: 0; padding-block: var(--status-space-2); }
.admin-bar .status-name { flex: 1 1 6rem; }
.admin-main { min-width: 0; padding: var(--status-space-6) var(--status-space-4) var(--status-space-16); }
.admin-nav { position: fixed; inset: 3.5rem 0 auto; width: auto; max-height: calc(100vh - 3.5rem); margin: 0; padding: var(--status-space-2); border: 0; border-bottom: 1px solid var(--status-line-strong); background: var(--status-panel); color: var(--status-text); overflow: auto; }
.admin-nav :is(a, button) { display: flex; align-items: center; gap: 0.625rem; min-height: 2.75rem; padding: 0 var(--status-space-3); border-radius: var(--status-radius); color: var(--status-text-muted); font-size: var(--status-size-small); text-decoration: none; transition: color var(--status-ease), background-color var(--status-ease); }
.admin-nav :is(a, button):hover { color: var(--status-text); }
.admin-nav a[aria-current] { background: color-mix(in srgb, var(--status-text) 7%, transparent); color: var(--status-text); font-weight: 500; }
.admin-nav .admin-role { margin-left: auto; }
.admin-nav button { width: 100%; border: 0; background: none; font-family: inherit; text-align: left; cursor: pointer; }
.admin-nav ul + ul { margin-top: var(--status-space-3); padding-top: var(--status-space-3); border-top: 1px solid var(--status-line); }

.admin h1 { font-size: clamp(1.5rem, 1.35rem + 0.6vw, 1.75rem); font-weight: 500; line-height: 1.2; letter-spacing: -0.03em; }
/* A long name or address breaks anywhere rather than widen the screen. */
.admin h1, .rows > li > div, .preview, .admin .timeline-text { min-width: 0; overflow-wrap: anywhere; }
.admin .muted { font-size: var(--status-size-small); }
.page-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--status-space-3) var(--status-space-6); margin-bottom: var(--status-space-6); }
.page-head-text { display: grid; gap: var(--status-space-2); }
.page-title { display: flex; flex-wrap: wrap; align-items: center; gap: var(--status-space-2) var(--status-space-4); }
.back { display: inline-flex; align-items: center; min-height: var(--status-target); gap: var(--status-space-1); margin-bottom: var(--status-space-3); color: var(--status-text-muted); font-size: var(--status-size-small); text-decoration: none; }
.back:hover { color: var(--status-text); }
.back .icon { width: 0.875rem; height: 0.875rem; rotate: 180deg; }
.actions { display: flex; flex-wrap: wrap; gap: var(--status-space-2); }
.button-danger { color: var(--status-major); }
.button-danger:hover { background: color-mix(in srgb, var(--status-major) 10%, transparent); color: var(--status-major); }

/* What the last action did, and questions before the next one */
.message { display: flex; gap: var(--status-space-3); margin-bottom: var(--status-space-6); padding: var(--status-space-3) var(--status-space-4); border: 1px solid var(--status-line-strong); border-radius: var(--status-radius-panel); background: var(--status-panel); font-size: var(--status-size-small); line-height: 1.375rem; }
.message > .icon { margin-top: 0.1875rem; color: var(--message-color, var(--status-ok)); }
.message-body { display: grid; flex: 1; gap: var(--status-space-2); min-width: 0; }
.message .actions { margin-top: var(--status-space-1); }
.message-ask { --message-color: var(--status-degraded); }
.message-bad { --message-color: var(--status-major); }

/* What the script or the server has nothing to say with yet */
.admin [hidden] { display: none; }

/* Rows in a panel */
.rows > li { display: flex; align-items: center; justify-content: space-between; gap: var(--status-space-3) var(--status-space-4); padding: var(--status-space-3) var(--status-space-5); font-size: var(--status-size-small); line-height: 1.375rem; }
.rows > li + li { border-top: 1px solid var(--status-line); }
.rows p { color: var(--status-text-muted); }
.row-title { color: var(--status-text); font-weight: 500; text-decoration: none; }
a.row-title:hover { text-decoration: underline; text-decoration-thickness: 1px; }
.rows > li > .icon-chevron { width: 0.875rem; height: 0.875rem; color: var(--status-text-muted); }
.rows .done { justify-content: flex-start; gap: var(--status-space-2); color: var(--status-text-muted); }
.rows .done .icon { color: var(--status-ok); }

/* People, keys and one's own account */
.person-row > div, .act-row > div, .key-row > div { flex: 1; min-width: 0; }
.person-row p, .key-row p { overflow-wrap: anywhere; }
.act-row { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: var(--status-space-3) var(--status-space-4); }
.act-row > .button { flex: none; }
.act-row .choice { margin-top: var(--status-space-2); }
.way { display: flex; align-items: center; gap: var(--status-space-3); min-height: var(--status-target); }
.way svg { flex: none; width: 1rem; height: 1rem; }
.key-row .confirm { margin-top: var(--status-space-2); }
.keys-over ul { display: grid; gap: var(--status-space-2); margin-top: var(--status-space-3); }
.keys-over b { margin-right: var(--status-space-1); color: var(--status-text); font-weight: 500; }
.key-row .message b { color: var(--status-text); }
.details dd { min-width: 0; overflow-wrap: anywhere; }
textarea.new-key { min-height: 0; font-family: var(--status-font-mono); word-break: break-all; resize: none; }

/* A row with something to choose or to press: under each other on a phone */
.row-wide > div:first-child { min-width: 0; }
.rows > .row-wide { flex-wrap: wrap; row-gap: var(--status-space-1); }
.row-wide a.row-title { display: flex; align-items: center; width: fit-content; min-height: var(--status-target); text-decoration: underline; text-decoration-color: var(--status-text-muted); text-decoration-thickness: 1px; }
.row-wide a.row-title:hover { text-decoration-color: currentcolor; }
.row-wide > .row-fields, .row-wide > .actions { flex: 1 0 100%; }
.row-fields { display: flex; gap: var(--status-space-2); }
.row-fields .input { flex: 1; min-width: 0; }
.row-trouble { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--status-space-2); }
.row-wide[draggable='true'] { cursor: grab; }
.row-wide > .actions .button { flex: 1; }
.button:disabled { opacity: 0.45; cursor: default; }

/* The monitor's checks: what a failure means is asked once a check is ticked */
${checkPanelStyle}

/* Form */
.form-section { padding: var(--status-space-5); }
.form-section + .form-section { border-top: 1px solid var(--status-line); }
.form-section > * + * { margin-top: var(--status-space-4); }
.form-section > .hidden-text + *, .form-section > .label + * { margin-top: 0; }
.field-row { display: grid; grid-template-columns: 1fr 1fr; gap: var(--status-space-3); }
.field-row > :first-child { grid-column: 1 / -1; }
.label .muted, .sub-label { color: var(--status-text-muted); font-weight: 400; }
.label .muted { margin-left: var(--status-space-2); }
.sub-label { display: block; margin-bottom: 0.375rem; font-size: var(--status-size-label); line-height: 1.25rem; }
.form-section > .hint, .hint { margin-top: var(--status-space-2); color: var(--status-text-muted); font-size: var(--status-size-label); line-height: 1.25rem; }
.part-choices { display: grid; grid-template-columns: 1fr 1fr; overflow: hidden; border: 1px solid var(--status-line-strong); border-radius: var(--status-radius); }
.part-choices .choice { align-items: center; min-height: var(--status-control); padding: var(--status-space-1) var(--status-space-3); transition: background-color var(--status-ease); }
.part-choices .choice input { margin-top: 0; }
.part-choices .choice:nth-child(even) { border-left: 1px solid var(--status-line); }
.part-choices .choice:nth-child(n + 3) { border-top: 1px solid var(--status-line); }
.part-choices .choice:hover, .part-choices .choice:has(:checked) { background: color-mix(in srgb, var(--status-text) 4%, transparent); }
.part-choices .choice:has(:focus-visible) { outline: 2px solid var(--status-focus); outline-offset: -2px; }
.part-choices input:focus-visible { outline: none; }
/* An incident that is over has an end, and an open one a state. A browser without :has() asks for both. */
form:has([name='isOver']:checked) .when-open { display: none; }
/* What the form shows depends on the state that is chosen, without a script. A browser without :has() shows both. */
form:has([name='state'][value='resolved']:checked) .when-unresolved { display: none; }
form:has([name='state']:not([value='resolved']):checked) .when-resolved { display: none; }
.when-none { display: none; }
form:has(select[data-part]):not(:has(select[data-part] option:checked:not([value='']))) .when-none { display: inline; }
.when-open + * { margin-top: var(--status-space-4); }
form:has([name='isOver']:checked) .when-open + * { margin-top: 0; }
.form-more-body:has([name='isOver']:not(:checked)) > .when-over { display: none; }
.form-more > summary { font-size: var(--status-size-small); font-weight: 500; }
.form-more-body { display: grid; gap: var(--status-space-5); margin-top: var(--status-space-5); }
.field-error { display: flex; gap: var(--status-space-2); margin-top: var(--status-space-2); color: var(--status-major); font-size: var(--status-size-label); line-height: 1.25rem; }
.field-error[hidden] { display: none; }
.field-error .icon { margin-top: 0.125rem; }
.form-section .field-error + .message { margin-top: var(--status-space-3); }
.input[aria-invalid='true'] { border-color: var(--status-major); }
.switches { display: grid; gap: var(--status-space-4); }
.form-send { display: grid; gap: var(--status-space-4); padding: var(--status-space-4) var(--status-space-5); border-top: 1px solid var(--status-line); }
.form-send p { font-size: var(--status-size-small); line-height: 1.375rem; }
.form-send .message, .form-section .message { margin-bottom: 0; }

select.input { overflow: hidden; padding-right: 2rem; white-space: nowrap; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%237b8d83' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4.5 6.5 3.5 3.5 3.5-3.5'/%3E%3C/svg%3E"); background-position: right 0.5rem center; background-repeat: no-repeat; background-size: 1rem; cursor: pointer; }
/* Where the browser lets us, the open list is ours too. */
@supports (appearance: base-select) {
  select.input, select.input::picker(select) { appearance: base-select; }
  select.input { display: flex; align-items: center; }
  select.input::picker-icon { display: none; }
  select.input::picker(select) { margin-top: var(--status-space-1); padding: var(--status-space-1); border: 1px solid var(--status-line-strong); border-radius: var(--status-radius-panel); background: var(--status-panel); box-shadow: 0 8px 24px -12px rgb(0 0 0 / 0.6); color: var(--status-text); font-size: var(--status-size-small); }
  select.input option { min-height: 2.25rem; padding: 0 var(--status-space-3); border-radius: var(--status-radius); }
  select.input option:is(:hover, :focus-visible) { outline: 0; background: color-mix(in srgb, var(--status-text) 8%, transparent); }
}

.segments { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; padding: 2px; border: 1px solid var(--status-control-line); border-radius: var(--status-radius); background: var(--status-inset); }
.zone-choice { margin-bottom: var(--status-space-3); }
.tap { display: contents; }
.draft-note { align-items: center; justify-content: space-between; }
.segments:has(> :nth-child(3):last-child) { grid-template-columns: repeat(3, 1fr); }
.placeholder { color: var(--status-text-muted); }
.segments label { position: relative; cursor: pointer; }
.segments input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.segments span { display: grid; min-height: calc(var(--status-control) - 0.375rem); border: 1px solid transparent; border-radius: 4px; color: var(--status-text-muted); font-size: var(--status-size-small); place-items: center; transition: color var(--status-ease), background-color var(--status-ease); }
.segments label:hover span { color: var(--status-text); }
.segments input:checked + span { border-color: var(--status-control-line); background: var(--status-panel); color: var(--status-text); font-weight: 500; }
.segments input:focus-visible + span { outline: 2px solid var(--status-focus); outline-offset: 1px; }
.pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(13.5rem, 1.3fr); align-items: center; gap: var(--status-space-3); font-size: var(--status-size-small); }
.pair + .pair, .pair + details, details > .pair { margin-top: var(--status-space-2); }

/* What readers will see */
.preview { padding: var(--status-space-4); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-inset); font-size: var(--status-size-small); line-height: 1.375rem; }
.preview > * + * { margin-top: var(--status-space-2); }
.preview-button { margin-top: var(--status-space-3); }
.preview-title { font-size: 1.125rem; line-height: 1.5rem; letter-spacing: -0.01em; }
.preview-parts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--status-space-1) var(--status-space-4); margin-top: var(--status-space-3); padding-top: var(--status-space-3); border-top: 1px solid var(--status-line); }

/* What happens by itself, and when */
.steps { display: grid; gap: var(--status-space-3); }
.steps li { display: grid; grid-template-columns: 3.25rem 1fr; gap: var(--status-space-3); font-size: var(--status-size-small); line-height: 1.375rem; }
.steps li[hidden] { display: none; }
.steps time { line-height: 1.375rem; }
.steps span { color: var(--status-text-muted); }
.steps b { color: var(--status-text); }
.big { font-size: 1.25rem; line-height: 1.75rem; letter-spacing: -0.02em; }
.details > div { display: grid; grid-template-columns: 5.5rem 1fr; gap: var(--status-space-1) var(--status-space-4); padding: var(--status-space-3) var(--status-space-5); font-size: var(--status-size-small); line-height: 1.375rem; }
.details > div + div { border-top: 1px solid var(--status-line); }
.details dt { color: var(--status-text-muted); }
.admin .timeline-text { font-size: var(--status-size-small); line-height: 1.375rem; }
.admin .timeline-item { padding-bottom: var(--status-space-4); }
.admin .timeline-item:last-child { padding-bottom: 0; }
.timeline-meta { display: flex; align-items: baseline; gap: var(--status-space-4); }
.timeline-edit { display: inline-flex; align-items: center; min-height: max(1.5rem, var(--status-target)); margin-block: calc((1.5rem - max(1.5rem, var(--status-target))) / 2); color: var(--status-text-muted); font-size: var(--status-size-label); }
.timeline-ago { color: var(--status-text-muted); font-size: var(--status-size-label); }
.quiet-end-block { margin-top: var(--status-space-6); }
.confirm { max-width: 36rem; margin-top: var(--status-space-6); }
.confirm > summary { width: fit-content; color: var(--status-major); font-size: var(--status-size-small); font-weight: 500; }
.confirm > summary .icon-chevron { color: inherit; }
.confirm .message { margin: var(--status-space-3) 0 0; }
.button-destructive { background: var(--status-major); color: var(--status-surface); }
.button-destructive:hover { background: color-mix(in srgb, var(--status-major) 86%, var(--status-text)); }
.delete { display: grid; gap: var(--status-space-3); justify-items: start; max-width: 28rem; margin-top: var(--status-space-3); }
.delete > div { width: 100%; }
.row-states { display: flex; flex-wrap: wrap; gap: 0 var(--status-space-4); }
.row-state { display: inline-flex; align-items: center; min-height: var(--status-target); color: inherit; text-decoration-color: var(--status-line-strong); }
.row-state:hover { color: var(--status-text); text-decoration: underline; }
.system { display: grid; gap: var(--status-space-2); font-size: var(--status-size-small); }
.system li { display: flex; align-items: baseline; justify-content: space-between; color: var(--status-text-muted); }

/* The change log: what to show, and what stood there before */
.log-filter { display: flex; align-items: flex-end; gap: var(--status-space-2); }
.log-filter > div { flex: 0 1 17rem; min-width: 0; }
.log > li > div { min-width: 0; overflow-wrap: anywhere; }
.log p { color: var(--status-text-muted); }
.old-text { margin-top: var(--status-space-1); }
.old-text .preview { margin: var(--status-space-1) 0 var(--status-space-2); }
.old-text dt { color: var(--status-text-muted); font-size: var(--status-size-label); }
.old-text dd { margin: 0; white-space: pre-wrap; }

/* Look and settings: files, the accent colour and links */
.input[type='file'] { height: auto; padding: 0.25rem; color: var(--status-text-muted); font-size: var(--status-size-small); cursor: pointer; }
.input[type='file']::file-selector-button { min-height: calc(var(--status-control) - 0.625rem); margin: 0 var(--status-space-3) 0 0; padding: 0 var(--status-space-3); border: 1px solid var(--status-line-strong); border-radius: 4px; background: transparent; color: var(--status-text); font: 500 var(--status-size-small) / 1 var(--status-font); cursor: pointer; }
.chosen-image { display: flex; flex-wrap: wrap; align-items: center; gap: var(--status-space-2) var(--status-space-4); margin-top: var(--status-space-3); }
.chosen-image + .choice { margin-top: var(--status-space-2); }
.chosen-image .brand-sample { min-height: 2.75rem; padding: var(--status-space-2) var(--status-space-3); }
.chosen-image img { display: block; width: auto; height: 1.75rem; max-width: 10rem; object-fit: contain; }
.colour-field { display: grid; grid-template-columns: minmax(0, 1fr) auto; }
.input[type='color'] { width: var(--status-control); margin: calc(1.6em + var(--status-space-2)) 0 0 var(--status-space-2); padding: 0.25rem; font-size: var(--status-size-small); cursor: pointer; }
.input[type='color'][hidden] { display: none; }
.link-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: var(--status-space-2); }
.link-row + .link-row { margin-top: var(--status-space-2); }
.link-row:has(.sub-label) + .link-row { margin-top: 0; }

/* The preview: the page in a frame, and the logo on both grounds */
[data-theme='dark'] { color-scheme: dark; }
.page-frame { display: block; width: 100%; height: 34rem; border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-inset); }
.brand-samples { display: grid; gap: var(--status-space-4); margin-top: var(--status-space-5); }
figure { min-width: 0; margin: 0; }
.brand-sample { display: flex; align-items: center; min-height: 3.5rem; padding: var(--status-space-2) var(--status-space-4); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-surface); color: var(--status-text); }
.tab-sample { display: flex; align-items: center; gap: var(--status-space-2); width: fit-content; max-width: min(100%, 15rem); padding: var(--status-space-2) var(--status-space-3); border: 1px solid var(--status-line); border-radius: var(--status-radius) var(--status-radius) 0 0; background: var(--status-inset); font-size: var(--status-size-label); line-height: 1.25rem; }
.tab-sample span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.settings-facts > div { grid-template-columns: 8rem minmax(0, 1fr); }
.settings-facts dd { overflow-wrap: anywhere; }

/* Code that somebody writes or copies. A long line scrolls, so that a line stays a line. */
.code-input, .code-text { font-family: var(--status-font-mono); line-height: 1.6; tab-size: 2; white-space: pre; overflow: auto; }
.code-text { max-height: 15rem; margin: var(--status-space-2) 0 0; padding: var(--status-space-3); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-inset); font-size: var(--status-size-figure); }
.custom-texts { grid-template-columns: minmax(0, 1fr); }
.custom-texts > .hint { margin-top: 0; }
.custom-texts summary { font-size: var(--status-size-small); }
.custom-texts code { display: inline-block; margin-right: var(--status-space-1); color: var(--status-text); font-family: var(--status-font-mono); font-size: var(--status-size-figure); }

/* The script shows this line, and only a mouse can do what it says. */
@media (pointer: coarse) {
  .drag-hint { display: none; }
}
/* On a phone a sentence needs the whole width, so its state stands under it. */
@media (max-width: 39.99rem) {
  .rows > .row-long { flex-wrap: wrap; }
  .rows > .row-long > div { flex: 1 0 100%; }
}
@media (max-width: 63.99rem) {
  .page-head > .actions { flex: 1 0 100%; }
  .page-head > .actions .button { flex: 1; }
  .form-send > .button { width: 100%; }
  .form-send > .actions > .button { flex: 1; }
  .form-section, .form-send, .rows > li, .details > div, .check-note, .check-others > summary { padding-inline: var(--status-space-4); }
}
@media (min-width: 40rem) {
  .field-row { grid-template-columns: 1.3fr 1fr 1fr; }
  .field-row > :first-child { grid-column: auto; }
  .field-row-two { grid-template-columns: 1fr 1fr; }
  .segments { grid-auto-columns: 1fr; grid-auto-flow: column; grid-template-columns: none; }
  .switches { grid-template-columns: repeat(3, auto); }
  .account-details > div { grid-template-columns: 7rem 1fr; }
  .rows > .row-wide { flex-wrap: nowrap; }
  .row-wide > .row-fields, .row-wide > .actions { flex: none; }
  .row-fields .input { flex: none; width: 13.5rem; }
}
@media (min-width: 64rem) {
  .admin { grid-template: 1fr / 15rem minmax(0, 1fr); }
  .admin-side { position: sticky; top: 0; height: 100vh; overflow: auto; }
  .admin-bar { padding-inline: var(--status-space-5); border-bottom: 0; }
  .admin-menu-button { display: none; }
  .admin-nav { position: static; display: block; max-height: none; padding: var(--status-space-2); border: 0; background: none; }
  .admin-nav :is(a, button) { min-height: 2rem; }
  .admin-main { border-left: 1px solid var(--status-line); padding: var(--status-space-8) var(--status-space-12) var(--status-space-16); }
  .admin-content { max-width: 70rem; }
  .admin .columns { grid-template-columns: minmax(0, 1fr) 21rem; }
  .admin .columns-even { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
  .admin .timeline { padding: var(--status-space-5); }
  .admin .panel-header { min-height: 2.75rem; }
  .admin .panel-title { font-size: 0.9375rem; }
  .admin .input { font-size: 0.9375rem; }
  .admin .code-input { font-size: var(--status-size-figure); }
  /* The fields and the button are one panel, with the preview beside them. In the page the preview stands between the two. */
  .admin .report { grid-template-rows: auto 1fr; row-gap: 0; }
  .report-fields { border-bottom: 0; border-radius: var(--status-radius-panel) var(--status-radius-panel) 0 0; }
  .report-preview { grid-row: span 2; }
  .report-send { grid-column: 1; border-radius: 0 0 var(--status-radius-panel) var(--status-radius-panel); }
  .form-send { grid-template-columns: 1fr auto; align-items: center; gap: var(--status-space-6); }
  .form-send > .message { grid-column: 1 / -1; }
  /* Three buttons leave no room for the sentence beside them. */
  .form-send:has(.actions > :nth-child(3)) { grid-template-columns: 1fr; }
  /* The panel stands beside the form, so the button that leads to it need not scroll past the message. */
  .settings-preview { scroll-margin-top: 12rem; }
}

/* A wide screen has room for the components that a phone folds away. */
@media (min-width: 64rem) {
  @supports selector(::details-content) {
    .form-more-narrow::details-content { content-visibility: visible; }
    .form-more-narrow > summary { display: none; }
  }
}
.report-send > .form-send { border-top: 0; }

/* A page that says no, and what it keeps */
.refusal { max-width: 36rem; }
.refusal .panel-body > * + * { margin-top: var(--status-space-4); }
.held-texts .preview { margin-top: var(--status-space-3); color: var(--status-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.held-texts .preview > p:first-child { margin-top: 0; }

/* Sign in */
.door { display: grid; align-content: center; justify-content: center; grid-template-columns: minmax(0, 23rem); min-height: 100vh; padding: var(--status-space-8) var(--status-space-4); }
.door h1 { margin-top: var(--status-space-8); font-size: 1.75rem; line-height: 1.2; letter-spacing: -0.03em; }
.door .lead { margin-top: var(--status-space-2); color: var(--status-text-muted); }
.door :is(form, .door-next) { display: grid; gap: var(--status-space-2); margin-top: var(--status-space-6); }
.door form > .button-secondary { justify-content: flex-start; gap: var(--status-space-3); }
.door form > .label { margin: 0; }
.door .door-next > form { margin: 0; }
.door .door-next > form > .button { justify-content: center; }
.door .button svg { width: 1rem; height: 1rem; }
.door details { margin-top: var(--status-space-6); color: var(--status-text-muted); font-size: var(--status-size-small); }
.door details p { margin-top: var(--status-space-3); }
.door pre { margin: var(--status-space-3) 0 0; padding: var(--status-space-3) var(--status-space-4); border: 1px solid var(--status-line); border-radius: var(--status-radius); background: var(--status-panel); color: var(--status-text); font: var(--status-size-figure) / 1.6 var(--status-font-mono); white-space: pre-wrap; }
.door .set-up-form { gap: var(--status-space-5); }
.set-up-form textarea.input { min-height: 10rem; }
.set-up-form details { margin: 0; }
.set-up-form details > div { margin-top: var(--status-space-2); color: var(--status-text); }
.set-up-form > .button + .hint { margin-top: calc(-1 * var(--status-space-3)); }
.door-notes { display: grid; gap: var(--status-space-1); margin: var(--status-space-4) 0 var(--status-space-6); padding-left: 1.125rem; color: var(--status-text-muted); list-style: disc; }
`;
