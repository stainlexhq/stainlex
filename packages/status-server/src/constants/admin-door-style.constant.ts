/** The end of the admin's style (F50, look guide §4): the pages that say no, the sign-in door and the set-up. */
export const adminDoorStyle = `/* A page that says no, and what it keeps */
.refusal { max-width: 36rem; }
.refusal .panel-body > * + * { margin-top: var(--status-space-4); }
.held-texts .preview { margin-top: var(--status-space-3); color: var(--status-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.held-texts .preview > p:first-child { margin-top: 0; }

/* Sign in */
.door { display: grid; align-content: center; justify-content: center; grid-template-columns: minmax(0, 23rem); min-height: 100vh; padding: var(--status-space-8) var(--status-space-4); }
.door h1 { margin-top: var(--status-space-8); font-size: 1.75rem; line-height: 1.2; letter-spacing: -0.03em; }
.door .lead { overflow-wrap: anywhere; margin-top: var(--status-space-2); color: var(--status-text-muted); }
.door :is(form, .door-next) { display: grid; gap: var(--status-space-2); margin-top: var(--status-space-6); }
.door .subscribe { gap: var(--status-space-4); }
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
/* The import: the width of a screen, before there is a page and a menu */
.admin.door-wide { display: block; border-left: 0; }
.door-wide > div { max-width: 70rem; margin-inline: auto; }
.door-wide h1 { margin-block: var(--status-space-8) var(--status-space-2); }
.door-wide h1 + .muted { margin-bottom: var(--status-space-6); }
.statuspage-name { white-space: nowrap; }
.statuspage-name svg { width: 1rem; height: 1rem; margin-inline: 0.125rem 0.375rem; vertical-align: -0.1875rem; }
.import-services .statuspage-name svg { margin-inline-start: 0; }
h1 .statuspage-name svg { width: 1.5rem; height: 1.5rem; margin-inline: 0.125rem 0.5rem; vertical-align: -0.25rem; }
.import-live { max-width: 44rem; }
.import-notes { display: grid; gap: var(--status-space-2); padding-left: 1.125rem; list-style: disc; }
.import-notes + p { margin-top: var(--status-space-3); }
.fold-end { display: inline-flex; flex: none; align-items: center; gap: var(--status-space-3); color: var(--status-text-muted); font-size: var(--status-size-small); }
.door-notes { display: grid; gap: var(--status-space-1); margin: var(--status-space-4) 0 var(--status-space-6); padding-left: 1.125rem; color: var(--status-text-muted); list-style: disc; }
`;
