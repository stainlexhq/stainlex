import type { DomainException } from '@stainlex/diagnostics';

import type { IDowntime } from './i-downtime.js';
import type { EmergencyFile } from './i-emergency-file.js';
import type { IIncident } from './i-incident.js';

/** What the files about one incident or downtime are put into (F50, design part 1 §5.4). */
export interface IEmergencyEventSource {
  /** The event as the page or the database has it; `null` when there is none with that id. */
  record: IIncident | IDowntime | null;
  /** Every readable file about it, in the order in which they count. */
  files: readonly EmergencyFile[];
  /** The ids of the files the event holds already. */
  heldIds: ReadonlySet<string>;
  /** The ids of the components on the page. */
  componentIds: ReadonlySet<string>;
}

/** One incident or downtime with its files (F50, design part 1 §5.4). */
export interface IEmergencyEvent {
  /** The event with its updates; what follows from them is still to be worked out. `null` when there is no such event. */
  record: IIncident | IDowntime | null;
  /** The ids of its files that are in it now. */
  heldIds: ReadonlySet<string>;
  /** The ids of the files that went through the rules now: the new ones, and those a new one may change. */
  judgedIds: ReadonlySet<string>;
  /** Why files did not fit as they are, by their ids. */
  refusals: ReadonlyMap<string, DomainException>;
}
