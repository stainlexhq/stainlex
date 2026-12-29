import { safeHtml } from '../services/safe-html.function.js';

/**
 * The drawing of each icon the public page and the admin share (F50, look guide §7): one line set on a 16 pixel grid, taken
 * over from the approved mockups. Each state has its own shape, so that it can be read without colour.
 */
export const pageIcons = {
  ok: safeHtml`<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.8 1.8 3.3-3.7"/>`,
  degraded: safeHtml`<path d="M8 2.4 14 13H2z"/><path d="M8 6.6v2.9M8 11.2v.1"/>`,
  partial: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M8 2v12a6 6 0 0 0 0-12z" fill="currentColor"/>`,
  major: safeHtml`<circle cx="8" cy="8" r="6"/><path d="m6 6 4 4M10 6l-4 4"/>`,
  maintenance: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M6.5 6v4M9.5 6v4"/>`,
  scheduled: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M8 4.75V8l2.25 1.5"/>`,
  unknown: safeHtml`<circle cx="8" cy="8" r="6"/><path d="M5.75 8h4.5"/>`,
  chevron: safeHtml`<path d="m6 4 4 4-4 4"/>`,
};

/** The name of an icon of {@link pageIcons}. */
export type PageIconName = keyof typeof pageIcons;

/** The states that have a mark, as the class names `state-<name>` spell them. */
export type PageState = Exclude<PageIconName, 'chevron'>;
