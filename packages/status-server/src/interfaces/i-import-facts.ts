import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type { INamedThings } from './i-import-report.js';
import type { IImportedSubscribers } from './i-imported-subscribers.js';
import type { IStagedPage } from './i-staged-documents.js';

/** What the components of an account are like. */
export interface IImportComponentFacts {
  count: number;
  groupCount: number;
  /** Those whose uptime Statuspage does not show, and so does not give. */
  uptimeHidden: INamedThings;
  /** Those that show only while they have trouble. */
  onlyWhenDegraded: INamedThings;
}

/** What the incidents and maintenances of an account are like, counted by the database. */
export interface IImportEventFacts {
  incidentCount: number;
  openIncidentCount: number;
  maintenanceCount: number;
  /** Maintenances that have not begun. */
  plannedCount: number;
  /** Maintenances that are going on. */
  runningCount: number;
  /** Postmortems that readers see. */
  postmortemCount: number;
  /** Those with fields of the team's own. */
  metadataCount: number;
  /** When the oldest began, as Statuspage writes a time; `null` without any. */
  oldestAt: string | null;
}

/** What the templates of an account are like. */
export interface IImportTemplateFacts {
  count: number;
  /** Those in a folder. */
  inFolderCount: number;
}

/** The people of an account, counted by the database: one row for each list and channel. */
export interface IImportPeopleRow {
  /** `activeSubscriber`, `quarantinedSubscriber` or `unsubscribed`. */
  kind: ImportItemKind;
  /** The channel, as Statuspage names it. */
  mode: string;
  count: number;
  /** Those with an address that a machine can be called at. */
  endpointCount: number;
}

/** The daily uptime that was read. */
export interface IImportUptimeFacts {
  /** The components with figures. */
  componentCount: number;
  /** `YYYY-MM-DD`; `null` without any. */
  firstDay: string | null;
  /** As `firstDay`. */
  lastDay: string | null;
}

/** What the report of an import says things about: counts and names, and nobody's address. */
export interface IImportFacts {
  /** The service the account is of. */
  source: ImportSource;
  page: IStagedPage;
  /** The page's time zone by its IANA name; `null` when nobody knows the one Statuspage gave. */
  zoneId: string | null;
  components: IImportComponentFacts;
  events: IImportEventFacts;
  /** The incidents with a postmortem that nobody has published. */
  drafts: INamedThings;
  /** The incidents and maintenances of which nothing was ever said. */
  emptyEvents: INamedThings;
  templates: IImportTemplateFacts;
  metrics: INamedThings;
  people: readonly IImportPeopleRow[];
  /** What would become of those who are still subscribed there. */
  arrivals: IImportedSubscribers;
  /** People who never confirmed. */
  unconfirmedCount: number;
  /** How many more people Statuspage counts than its lists had. */
  unreadCount: number;
  uptime: IImportUptimeFacts;
  /** Outages of the day of the reading that belong to no incident and are over, by component and day. */
  lostOutages: INamedThings;
  /** Why the people of Instatus were not read; `null` when they were, and for Statuspage. */
  peopleGap: PeopleGap | null;
  /** The lists that Statuspage did not give to this key or this plan. */
  refusedLists: readonly ImportItemKind[];
}
