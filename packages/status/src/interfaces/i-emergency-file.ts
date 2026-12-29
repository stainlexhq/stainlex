import type { EmergencyAction } from '../enums/emergency-action.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IClaimedStatus } from './i-claimed-status.js';

/** What an `openIncident` says. Times in these files are UTC, such as `2026-12-29T14:44:00.000Z`. */
export interface IOpenIncidentFields {
  /** Its title. */
  name: string;
  /** Its first state, one of the open ones. */
  state: IncidentState;
  /** The text of its first update. */
  message: string;
  /** What it says of which component. */
  components?: readonly IClaimedStatus[];
  /** When the trouble began; without it, when the file was written. */
  startedAt?: string;
}

/** What an `addUpdate` says. */
export interface IAddUpdateFields {
  /** The state to go to; without it, the state stays. */
  state?: IncidentState;
  /** The text. */
  message: string;
  /** What changes for which component. */
  components?: readonly IClaimedStatus[];
}

/** What a `resolve` says. */
export type IResolveFields = Omit<IAddUpdateFields, 'state'>;

/** What an `addDowntime` says. */
export interface IAddDowntimeFields {
  /** Its title. */
  name: string;
  /** The text readers see until it starts. */
  message: string;
  /** The components it is about. */
  componentIds?: readonly string[];
  /** The planned start. */
  scheduledFor: string;
  /** The planned end. */
  scheduledUntil: string;
}

/** What starting, finishing or cancelling a downtime says. */
export interface IDowntimeStepFields {
  /** The text; without it, readers get the usual sentence. */
  message?: string;
}

/** What a `changeDowntime` says, at least one of them. */
export interface IChangeDowntimeFields extends IDowntimeStepFields {
  /** The new planned start. */
  scheduledFor?: string;
  /** The new planned end. */
  scheduledUntil?: string;
}

/** What a `setComponent` says. */
export interface ISetComponentFields {
  /** The component. */
  componentId: string;
  /** Its status by hand. */
  status: ComponentStatus;
}

/** The fields each action may hold, and no other (F50, appendix §F). Every one of them is public. */
export interface IEmergencyFieldsByAction {
  [EmergencyAction.openIncident]: IOpenIncidentFields;
  [EmergencyAction.addUpdate]: IAddUpdateFields;
  [EmergencyAction.resolve]: IResolveFields;
  [EmergencyAction.addDowntime]: IAddDowntimeFields;
  [EmergencyAction.startDowntime]: IDowntimeStepFields;
  [EmergencyAction.finishDowntime]: IDowntimeStepFields;
  [EmergencyAction.cancelDowntime]: IDowntimeStepFields;
  [EmergencyAction.changeDowntime]: IChangeDowntimeFields;
  [EmergencyAction.setComponent]: ISetComponentFields;
}

/** One action with its fields. */
export interface IEmergencyChangeOf<TAction extends EmergencyAction> {
  /** What is done. */
  action: TAction;
  /** What it says. */
  fields: IEmergencyFieldsByAction[TAction];
}

/** What a person changes without the admin (F50, design part 1 §5.4). */
export type EmergencyChange = {
  [TAction in EmergencyAction]: IEmergencyChangeOf<TAction>;
}[EmergencyAction];

/** What a file in `emergency/` says besides the change itself. */
export interface IEmergencyFileHead {
  /** The shape's version. */
  schemaVersion: number;
  /** Its id, which is also that of its change in the database, and of the update it adds. */
  id: string;
  /**
   * When it was written, in UTC. It is later than everything its writer had read, whatever the clocks say. So files are in
   * the order of this time and, within one millisecond, of their ids.
   */
  at: string;
  /** The version of stainlex that wrote it. */
  generator: string;
  /** The page it is about. A store holds one page, and a file of another one got there by mistake. */
  pageId: string;
  /** The incident or downtime it is about; `null` for a component. The command line makes it for the two actions that open one. */
  incidentId: string | null;
}

/** `emergency/<id>.json` (F50, design part 1 §5.4, appendix §F): the record of a change written without the admin. */
export type EmergencyFile = EmergencyChange & IEmergencyFileHead;
