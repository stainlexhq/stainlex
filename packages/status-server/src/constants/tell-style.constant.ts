/** How the forms say who will be told (F50, task 1796): the switch decides which of two sentences is there, without a script. */
export const tellStyle = `form:has([name='isTelling']:checked) .when-silent, form:has([name='isTelling']:not(:checked)) .when-telling { display: none; }
form:has([name='isAutomatic']:not(:checked)) .when-automatic { display: none; }
.form-send-text { display: grid; gap: var(--status-space-2); min-width: 0; }
.form-send-text .tell-choice + * { margin-top: 0; }
.timeline-told { grid-column: 1 / -1; font-size: var(--status-size-label); line-height: 1.25rem; color: var(--status-text-muted); }
.when-none { display: none; }
form:has(select[data-part]):not(:has(select[data-part] option:checked:not([value='']))) .when-none { display: inline; }`;
