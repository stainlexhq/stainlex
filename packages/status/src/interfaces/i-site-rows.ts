import type { ISiteComponentRow } from './i-site-component-row.js';
import type { ISiteEventComponentRow } from './i-site-event-component-row.js';
import type { ISiteEventRow } from './i-site-event-row.js';
import type { ISiteGroup } from './i-site-group.js';
import type { ISiteImportedDayRow } from './i-site-imported-day-row.js';
import type { ISiteLinkedPageRow } from './i-site-linked-page-row.js';
import type { ISitePageRow } from './i-site-page-row.js';
import type { ISiteSpanRow } from './i-site-span-row.js';
import type { ISiteUpdateRow } from './i-site-update-row.js';

/**
 * The rows a public model is made from, all of one revision of the page (F50, design part 1 §5.3).
 *
 * @remarks
 * Not public yet: they also have the page's settings, unpublished postmortems, the archived components, whose names an old event may need, and the
 * uptime of components that do not show it. `SiteModelMapperService` takes out of them what is public.
 */
export interface ISiteRows {
  /** The page; its `revision` is the one all the rows are of. */
  page: ISitePageRow;
  /** The groups, in the page's order. */
  groups: ISiteGroup[];
  /** The components, in the page's order, archived ones last. */
  components: ISiteComponentRow[];
  /** The spans that reach into the 90 days, oldest first. Each component on the page has exactly one that is open. */
  spans: ISiteSpanRow[];
  /** The imported days among the 90, oldest first. */
  importedDays: ISiteImportedDayRow[];
  /** The public events, the newest start first. */
  events: ISiteEventRow[];
  /** What the events claim for components. */
  eventComponents: ISiteEventComponentRow[];
  /** The events' public updates, newest first. */
  updates: ISiteUpdateRow[];
  /** The list of other status pages, in its order, with what was read of each. */
  linkedPages: ISiteLinkedPageRow[];
  /** The files of `emergency/` whose change is in these rows, or that a person has decided about. */
  heldEmergencyIds: string[];
}

/** The part of them that events are made from. */
export type SiteEventRows = Pick<
  ISiteRows,
  'components' | 'events' | 'eventComponents' | 'updates'
>;
