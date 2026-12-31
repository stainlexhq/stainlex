import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IDowntimeWindow } from './i-downtime-window.js';
import type { IIncident } from './i-incident.js';
import type { IIncidentUpdate } from './i-incident-update.js';
import type { ISitePostmortem } from './i-site-postmortem.js';

/** An update as an import brings it. Whether people are told of it is no question: nobody is. */
export type ImportedUpdate = Pick<
  IIncidentUpdate,
  'id' | 'state' | 'body' | 'displayAt' | 'createdAt' | 'components'
>;

/** What an imported incident and an imported downtime both have (F50, design part 3 §13): the ids and times of the old page. */
interface IImportedEvent extends Pick<
  IIncident,
  'id' | 'name' | 'impactOverride' | 'createdAt' | 'updatedAt' | 'metadataJson'
> {
  /** How bad the old page said it is. */
  impact: IncidentImpact;
  /** Its updates in the order of their times. **Its state is that of the last one.** A component that is not on the page is left out. */
  updates: readonly ImportedUpdate[];
}

/** An incident as an import brings it. */
export interface IImportedIncident extends IImportedEvent {
  /** When the trouble began: not after the first update. */
  startedAt: number;
  /** The postmortem that readers could see; `null` for none. */
  postmortem: ISitePostmortem | null;
  /** Whether the old page has one of which nobody could tell that readers see it. Then the one that is here stays. */
  isPostmortemUnproven?: boolean;
}

/** A planned downtime as an import brings it. */
export interface IImportedDowntime extends IImportedEvent, IDowntimeWindow {
  /** The components it is about. */
  componentIds: readonly string[];
  /** Those of them that it shows as "under maintenance" while it is going on. */
  claimedIds: readonly string[];
  isStartAutomatic: boolean;
  isEndAutomatic: boolean;
  /** Whether its components work again by themselves once it is completed. */
  isReleasingComponents: boolean;
}
