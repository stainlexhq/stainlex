import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type { ImportSubject } from '../enums/import-subject.enum.js';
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
  /** Those of them that start by themselves at their time. The others wait for somebody. */
  selfStartingCount: number;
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

/** What of an account stays where it is, and what its service does not say (F50, task 1908). For Statuspage there is nothing of it. */
export interface IImportLeftFacts {
  /** Incidents and maintenances that the public page does not show. Only their number may be told. */
  hiddenEventCount: number;
  /** Those of them that are here already, by their names here. They stay as they are, and readers see them. */
  keptEvents: INamedThings;
  /** Maintenances that were not found on the public page: private ones, those that were called off, and any that could not be read. */
  unprovenMaintenances: INamedThings;
  /** Those of them that are here already. They stay as they are. */
  keptMaintenances: INamedThings;
  /** Components and groups that the public page does not show. They and their uptime stay behind. */
  hiddenComponents: INamedThings;
  /** Those of them that are here already, from an import before. They stay as they are, and readers see them. */
  keptComponents: INamedThings;
  /** Things with a state that nobody here knows. */
  unknownThings: INamedThings;
  /** Incidents with a postmortem that was not found on their public page. It may be a draft, so it stays behind. */
  unprovenPostmortems: INamedThings;
  /** Those of them whose postmortem is here already. It stays as it is. */
  keptPostmortems: INamedThings;
  /** Announcements that readers see there now. There is no place for them here. */
  notices: INamedThings;
  /** Incidents that say by themselves how much of the time counts as down: here the uptime of their days differs. */
  ownPercentages: INamedThings;
  /** Maintenances that come again and again. Only the one that is listed comes over. */
  repeatedMaintenances: INamedThings;
  /** What the service gives of no account. */
  notGiven: readonly ImportSubject[];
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
  /** What has an id that no address here can have, and so stays behind. */
  unusableIds: INamedThings;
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
  /** Those among them that were left out because they had no end. */
  endlessLists: readonly ImportItemKind[];
  left: IImportLeftFacts;
}
