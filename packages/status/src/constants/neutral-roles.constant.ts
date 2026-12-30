/**
 * The `--status-*` properties of the shared style that are neutral, by what they do (F50, look guide §3, task 1798). They lean to the
 * hue of a team's own colour. `--status-bar-none` and `--status-maintenance` are not here: they are states.
 */
export const neutralRoles = {
  /** What things stand on; the tick on the accent is as light or dark as the page. */
  grounds: ['surface', 'panel', 'inset', 'field', 'on-accent'],
  /** What stands on them: lines and text. */
  inks: ['line', 'line-strong', 'control-line', 'text', 'text-soft', 'text-muted'],
} as const;
