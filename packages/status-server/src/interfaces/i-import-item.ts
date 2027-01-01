import type { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportItemState } from '../enums/import-item-state.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IAccountPage, IImportResult, IImportWritingNote } from './i-import-run.js';
import type { IStatuspageComponent, IStatuspageComponentGroup } from './i-statuspage-component.js';
import type { IStatuspageIncident } from './i-statuspage-incident.js';
import type { IStatuspageMetric } from './i-statuspage-metric.js';
import type { IStatuspagePage } from './i-statuspage-page.js';
import type {
  IStatuspageSubscriber,
  StatuspageSubscriberCounts,
} from './i-statuspage-subscriber.js';
import type { IStatuspageTemplate } from './i-statuspage-template.js';

/** What is noted about an import as a whole. */
export interface IImportStart {
  /** The id of the page in Statuspage. */
  pageId: string;
}

/** How far a list has been read. */
export interface IImportListProgress {
  /** The number of the page to ask for next. */
  nextPage: number;
  /** Whether Statuspage does not give this list to this key or this plan (403). Then nothing of it is there. */
  isRefused: boolean;
  /** The sorted ids of the last page that came, as JSON. An import that an earlier release began has none. */
  lastIds?: string;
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
  [ImportItemKind.page]: IStatuspagePage;
  [ImportItemKind.component]: IStatuspageComponent;
  [ImportItemKind.componentGroup]: IStatuspageComponentGroup;
  [ImportItemKind.incident]: IStatuspageIncident;
  /** `null` before it is read, and when it was deleted meanwhile. */
  [ImportItemKind.openMaintenance]: IStatuspageIncident | null;
  [ImportItemKind.template]: IStatuspageTemplate;
  [ImportItemKind.unusableId]: IUnusableId;
  [ImportItemKind.metric]: IStatuspageMetric;
  [ImportItemKind.activeSubscriber]: IStatuspageSubscriber;
  [ImportItemKind.quarantinedSubscriber]: IStatuspageSubscriber;
  [ImportItemKind.unsubscribed]: IStatuspageSubscriber;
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
