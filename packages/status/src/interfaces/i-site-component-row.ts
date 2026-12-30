import type { ISiteComponent } from './i-site-component.js';

/** A component as the public model's query gives it (F50, appendix §A). */
export interface ISiteComponentRow extends Omit<
  ISiteComponent,
  'shownStatus' | 'isShownOnlyWhenDegraded' | 'uptime'
> {
  /** 1 when the page hides it while it works. */
  isShownOnlyWhenDegraded: number;
  /** 1 when the page shows its uptime. */
  isUptimeShown: number;
  /** When it was taken off the page; `null` while it is on it. */
  archivedAtMs: number | null;
}
