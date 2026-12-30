/** The style of the choice of what to hear of (F50, look guide §6): a part of `status.css`, and of a subscriber's own page. */
export const signUpStyle = `.subscribe { display: grid; gap: var(--status-space-4); }
.subscribe-row { display: flex; gap: var(--status-space-2); }
.subscribe-row .input { flex: 1; min-width: 0; }
.subscribe-parts { display: none; grid-template-columns: 1fr 1fr; gap: 0 var(--status-space-4); margin-top: var(--status-space-2); padding-top: var(--status-space-2); border-top: 1px solid var(--status-line); }
.subscribe:has(#only-parts:checked) .subscribe-parts { display: grid; }
.subscribe-parts .choice { overflow-wrap: anywhere; }
`;
