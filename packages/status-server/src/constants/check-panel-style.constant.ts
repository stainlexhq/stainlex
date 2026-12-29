/** The checks of the monitor that watch a component, on its screen (F50, task 1763); a part of `adminStyle`. */
export const checkPanelStyle = `.check-note { padding: var(--status-space-4) var(--status-space-5); color: var(--status-text-muted); font-size: var(--status-size-small); line-height: 1.375rem; }
.check-note b { color: var(--status-text); font-weight: 500; }
.check-note + .rows, .rows + .check-note, .check-others { border-top: 1px solid var(--status-line); }
.check-others > summary { padding-inline: var(--status-space-5); color: var(--status-text-muted); font-size: var(--status-size-small); }
.check-others > .rows { border-top: 1px solid var(--status-line); }
.check-row .choice { overflow-wrap: anywhere; }
.check-row .row-trouble { padding-left: 1.625rem; }
.check-row .row-fields { align-items: center; }
.check-row .sub-label { margin-bottom: 0; }
.check-row:not(:has(.choice :checked)) .row-fields { display: none; }`;
