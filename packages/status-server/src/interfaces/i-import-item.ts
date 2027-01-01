import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportItemState } from '../enums/import-item-state.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type { INamedThings } from './i-import-report.js';
import type { IAccountPage, IImportResult, IImportWritingNote } from './i-import-run.js';
import type { IImportSourceNote } from './i-import-source-note.js';
import type {
  IStagedIncident,
  IStagedNamedThing,
  IStagedOutage,
  IStagedPage,
  IStagedProof,
  IStagedTemplate,
  StagedComponent,
  StagedComponentGroup,
  StagedMetric,
  StagedSubscriber,
} from './i-staged-documents.js';
import type { StatuspageSubscriberCounts } from './i-statuspage-subscriber.js';

/** What is noted about an import as a whole. */
export interface IImportStart extends IImportSourceNote {
  /** The id of the page at its service. */
  pageId: string;
}

/** How far a list has been read. */
export interface IImportListProgress {
  /** The number of the page to ask for next. */
  nextPage: number;
  /** Whether Statuspage does not give this list to this key or this plan (403). Then nothing of it is there. */
  isRefused: boolean;
  /** Of the people of Instatus: why there is nothing of the list. */
  gap?: PeopleGap;
  /** Of the same: how many of its rows had stood in an earlier place already. Then as many others may be in none. */
  repeatedCount?: number;
  /** When the last page was read, in milliseconds since 1970. This and the next three are left out for Statuspage. */
  readAtMs?: number;
  /** How many of its things the public page does not show. Nothing else is kept of them, unless they are here already. */
  hiddenCount?: number;
  /** Those with a state that nobody here knows. They stay behind. */
  unknownThings?: INamedThings;
  /** Of the days that are worked out here: in which time zone. */
  zoneId?: string;
  /** The sorted ids of the last page that came, as JSON. An import that an earlier release began has none. */
  lastIds?: string;
  /** Whether the list is left out, as a refused one is, because it had no end. */
  isEndless?: boolean;
}

/** The downtime of a component over whole days of the page's zone. */
export interface IImportUptime {
  componentId: string;
  /** `YYYY-MM-DD`. */
  firstDay: string;
  /** `YYYY-MM-DD`. A range of more than one day that has been read has no downtime on any of them. */
  lastDay: string;
  /** `null` before it is read, and when Statuspage gives no uptime of the component. */
  majorSeconds: number | null;
  /** As `majorSeconds`. */
  partialSeconds: number | null;
}

/** What is kept of something whose id cannot be one here. */
export interface IUnusableId {
  /** What it would have been. */
  kind: ImportItemKind;
  /** What it is called there; for a person never their address. */
  name: string;
}

/** What a person answered to the question of the preview. */
export interface IImportChoice {
  oldSubscribers: OldSubscriberChoice;
}

/** What a row of each kind holds. */
export interface IImportDocuments {
  [ImportItemKind.import]: IImportStart;
  [ImportItemKind.list]: IImportListProgress;
  [ImportItemKind.page]: IStagedPage;
  [ImportItemKind.component]: StagedComponent;
  [ImportItemKind.componentGroup]: StagedComponentGroup;
  [ImportItemKind.hiddenComponent]: IStagedNamedThing;
  [ImportItemKind.incident]: IStagedIncident;
  [ImportItemKind.hiddenEvent]: IStagedNamedThing;
  /** `null` before it is read, and when it was deleted meanwhile. */
  [ImportItemKind.openMaintenance]: IStagedIncident | null;
  [ImportItemKind.maintenance]: IStagedIncident;
  [ImportItemKind.unprovenMaintenance]: IStagedNamedThing;
  [ImportItemKind.outage]: IStagedOutage;
  [ImportItemKind.publicProof]: IStagedProof;
  [ImportItemKind.template]: IStagedTemplate;
  [ImportItemKind.unusableId]: IUnusableId;
  [ImportItemKind.metric]: StagedMetric;
  [ImportItemKind.notice]: IStagedNamedThing;
  [ImportItemKind.activeSubscriber]: StagedSubscriber;
  [ImportItemKind.recountedSubscriber]: StagedSubscriber;
  [ImportItemKind.quarantinedSubscriber]: StagedSubscriber;
  [ImportItemKind.unsubscribed]: StagedSubscriber;
  [ImportItemKind.subscriberCounts]: StatuspageSubscriberCounts;
  [ImportItemKind.uptime]: IImportUptime;
  [ImportItemKind.dayUnderWay]: IImportUptime;
  [ImportItemKind.choice]: IImportChoice;
  [ImportItemKind.otherPage]: IAccountPage;
  [ImportItemKind.writing]: IImportWritingNote;
  [ImportItemKind.result]: IImportResult;
}

/** One row of the staging table. */
export interface IImportItem<TKind extends ImportItemKind = ImportItemKind> {
  kind: TKind;
  /** Its id in Statuspage; for what has none there, a name of ours. */
  externalId: string;
  state: ImportItemState;
  document: IImportDocuments[TKind];
}

/** A row of the staging table as the database has it. */
export interface IImportItemRow {
  externalId: string;
  state: ImportItemState;
  documentJson: string;
}
