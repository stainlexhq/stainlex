import { safeHtml } from '../services/safe-html.function.js';

/** The drawing of each icon (F50, look guide §7): one line set on a 16 pixel grid, taken over from the approved mockups. */
export const adminIcons = {
  home: safeHtml`<path d="M2.5 7 8 2.5 13.5 7v6.5h-11z"/><path d="M6.5 13.5V9.5h3v4"/>`,
  incidents: safeHtml`<path d="M1.75 8.5h2.5l2-5 3 9.5 2-4.5h3"/>`,
  scheduled: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M8 4.75V8l2.25 1.5"/>`,
  components: safeHtml`<path d="M2.5 2.5h4.25v4.25H2.5zM9.25 2.5h4.25v4.25H9.25zM2.5 9.25h4.25v4.25H2.5zM9.25 9.25h4.25v4.25H9.25z"/>`,
  templates: safeHtml`<path d="M3.5 2h6l3 3v9h-9z"/><path d="M6 8h4M6 10.75h4"/>`,
  subscribers: safeHtml`<path d="M2 3.5h12v9H2z"/><path d="m2.25 4 5.75 5 5.75-5"/>`,
  people: safeHtml`<circle cx="8" cy="5.25" r="2.75"/><path d="M2.75 14c.4-3 2.4-4.5 5.25-4.5s4.85 1.5 5.25 4.5"/>`,
  settings: safeHtml`<path d="M2 5h6M11.5 5H14M2 11h2.5M8 11h6"/><circle cx="9.75" cy="5" r="1.75"/><circle cx="6.25" cy="11" r="1.75"/>`,
  import: safeHtml`<path d="M8 2v8M5 7.25 8 10l3-2.75M2.5 13.5h11"/>`,
  log: safeHtml`<path d="M5.5 4H14M5.5 8H14M5.5 12H14M2.25 4h.1M2.25 8h.1M2.25 12h.1"/>`,
  external: safeHtml`<path d="M6 3H3v10h10v-3M9 2.75h4.25V7M13 3 7.5 8.5"/>`,
  major: safeHtml`<circle cx="8" cy="8" r="6"/><path d="m6 6 4 4M10 6l-4 4"/>`,
  chevron: safeHtml`<path d="m6 4 4 4-4 4"/>`,
  degraded: safeHtml`<path d="M8 2.4 14 13H2z"/><path d="M8 6.6v2.9M8 11.2v.1"/>`,
  ok: safeHtml`<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.8 1.8 3.3-3.7"/>`,
  maintenance: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M6.5 6v4M9.5 6v4"/>`,
  unknown: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M5.75 8h4.5"/>`,
  partial: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M8 2v12a6 6 0 0 0 0-12z" fill="currentColor"/>`,
  signOut: safeHtml`<path d="M6.5 2.5h-4v11h4M6 8h7.5M11 5.25 13.75 8 11 10.75"/>`,
};

/** The name of an icon of {@link adminIcons}. */
export type AdminIconName = keyof typeof adminIcons;
