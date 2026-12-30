/**
 * What the screens of the status hub add to the admin's style (F50, hub design H7), from `hub.css` of the approved mockups:
 * the pages that were looked up, and how readers will see them.
 */
export const linkedPageStyle = `

/* Status hub: what a look-up found */
.admin .stack > * { min-width: 0; }
.preview-list { display: grid; gap: var(--status-space-3); }
.preview-list li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--status-space-1) var(--status-space-4); }
.found-row { display: grid; gap: var(--status-space-3); padding: var(--status-space-4) var(--status-space-5); font-size: var(--status-size-small); line-height: 1.375rem; }
.found-row + .found-row { border-top: 1px solid var(--status-line); }
.found-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--status-space-1) var(--status-space-4); overflow-wrap: anywhere; }
.found-row .field-row { grid-template-columns: minmax(0, 1fr); }
@media (min-width: 40rem) { .found-row .field-row { grid-template-columns: 1.3fr 1fr; } .found-row .field-row > :first-child { grid-column: auto; } }`;
