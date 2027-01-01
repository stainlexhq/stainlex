/** The change log: its filter, its lines and what stood there before; a part of `adminStyle`. */
export const changeLogStyle = `/* The change log: what to show, and what stood there before */
.log-filter { display: flex; align-items: flex-end; gap: var(--status-space-2); }
.log-filter > div { flex: 0 1 17rem; min-width: 0; }
.log > li > div { min-width: 0; overflow-wrap: anywhere; }
.log p { color: var(--status-text-muted); }
.old-text { margin-top: var(--status-space-1); }
.old-text .preview { margin: var(--status-space-1) 0 var(--status-space-2); }
.old-text dt { color: var(--status-text-muted); font-size: var(--status-size-label); }
.old-text dd { margin: 0; white-space: pre-wrap; }`;
