/**
 * What the settings show of the names that a team's own CSS can rely on: the ones most brands need. The whole list, which is a
 * promise until a new major version, is in the look guide (F50, D263, look guide §11).
 */
export const customStyleHelp = {
  properties: [
    '--status-surface',
    '--status-panel',
    '--status-line',
    '--status-text',
    '--status-text-muted',
    '--status-accent',
    '--status-button',
    '--status-bar',
    '--status-font',
    '--status-radius-panel',
  ],
  classes: [
    'status-header',
    'status-hero',
    'highlight',
    'panel',
    'panel-title',
    'state',
    'part',
    'timeline',
    'past',
    'button',
    'status-footer',
  ],
  example: `:root {
  --status-accent: light-dark(#3b2fb8, #b9b6e6);
  --status-font: Georgia, serif;
  --status-radius-panel: 0;
}
.panel-title { font-weight: 700; }`,
} as const;
