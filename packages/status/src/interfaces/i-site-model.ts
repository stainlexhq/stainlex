import type { OverallStatus } from '../enums/overall-status.enum.js';
import type { ISiteComponent } from './i-site-component.js';
import type { ISiteDays } from './i-site-days.js';
import type { ISiteEvent } from './i-site-event.js';
import type { ISiteGroup } from './i-site-group.js';
import type { ISiteLinkedPage } from './i-site-linked-page.js';
import type { ISitePage } from './i-site-page.js';

/**
 * Everything that may be public (F50, design part 1 §5.3, appendix §F): the content of `site.json`.
 *
 * @remarks
 * **This is an allow-list.** Every public file is drawn from it, so what has no field here cannot get out. A field is
 * added only for something every stranger may read, and `SiteModelMapperService` fills it by name.
 *
 * The page is this model plus every file in `emergency/` it does not hold yet (§5.4), so it also has what the CLI needs to
 * go on without the admin. Times are milliseconds since 1970; days are `YYYY-MM-DD` in the page's time zone.
 */
export interface ISiteModel {
  /** The shape's version. A reader refuses a newer one than it knows. */
  schemaVersion: number;
  /** The number of the pass that made it, higher than any before; a page compares it with `live.json`. */
  serial: number;
  /** When the page last changed. */
  changedAtMs: number;
  /** The 90 days the uptime covers. */
  days: ISiteDays;
  /** The status of the page as a whole: of its components, or of the list when it has only that. */
  overallStatus: OverallStatus;
  /** The page's name and look. */
  page: ISitePage;
  /** The groups, by their position. */
  groups: ISiteGroup[];
  /** The components on the page, in its order, those of one group together. */
  components: ISiteComponent[];
  /** Open and planned events, those of the 90 days, and at least the 50 newest. The newest start is first. */
  events: ISiteEvent[];
  /** The list of other status pages, in its order; empty for a page that has none. */
  linkedPages: ISiteLinkedPage[];
  /** The files of `emergency/` whose change is in this model. An id leaves when its file is deleted. */
  emergencyIds: string[];
}
