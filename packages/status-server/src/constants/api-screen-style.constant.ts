/** The screen "API" (F50, D264); a part of `adminStyle`. */
export const apiScreenStyle = `/* The API: calls by their names, and code to copy */
.api-code { font-family: var(--status-font-mono); font-size: var(--status-size-figure); overflow-wrap: anywhere; }
.api-method { flex: none; width: 3.75rem; color: var(--status-text-muted); font-family: var(--status-font-mono); font-size: var(--status-size-figure); }
.api-calls > li { justify-content: flex-start; }
.api-calls > li > div { flex: 1; min-width: 0; }
.api-calls a.row-title { display: inline-flex; align-items: center; min-height: var(--status-target); }
.api-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--status-space-1) var(--status-space-4); }
.api-body { display: grid; gap: var(--status-space-4); font-size: var(--status-size-small); line-height: 1.375rem; }
.api-body > * { min-width: 0; }
.api-body h3 { margin-bottom: var(--status-space-2); font-size: var(--status-size-small); font-weight: 500; }
.api-command .code-text { max-height: none; margin: 0; }
.api-command .button { margin-top: var(--status-space-2); }
.api-facts > div { grid-template-columns: 5.5rem minmax(0, 1fr); }
.api-facts dd { margin: 0; overflow-wrap: anywhere; }
.api-fields { display: grid; gap: var(--status-space-4); }
.api-fields p { overflow-wrap: anywhere; }
.api-fields b { font-weight: 500; }
.api-fields .api-fields { margin-top: var(--status-space-3); padding-left: var(--status-space-4); border-left: 1px solid var(--status-line); }
.api-trial-fields { display: grid; gap: var(--status-space-4); }
/* Drawn as dots, but no field for a password: a browser would offer to keep it. */
.key-input { font-family: var(--status-font-mono); -webkit-text-security: disc; }
.api-answer .code-text { max-height: 28rem; margin: 0; }
@media (min-width: 40rem) {
  .api-trial-fields { grid-template-columns: 1fr 1fr; }
  .api-trial-fields > .api-wide { grid-column: 1 / -1; }
}`;
