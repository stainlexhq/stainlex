import type { IStatusAdminCall } from '@stainlex/core';
import {
  EmergencyAction,
  type EmergencyFile,
  type IAddDowntimeFields,
  type IAddUpdateFields,
  type IOpenIncidentFields,
  PublicEventState,
} from '@stainlex/status';

/** What a change says to the admin besides what readers see. */
export interface IAdminChangeOptions {
  /** Whether it records an incident that is over. */
  isBackfilled: boolean;
  /** Whether subscribers are to be told, as `--tell` says; `undefined` when it does not. */
  isTold: boolean | undefined;
}

/** The state an action goes to by itself. */
const statesByAction: ReadonlyMap<EmergencyAction, PublicEventState> = new Map([
  [EmergencyAction.resolve, PublicEventState.resolved],
  [EmergencyAction.startDowntime, PublicEventState.inProgress],
  [EmergencyAction.finishDowntime, PublicEventState.completed],
]);

/**
 * Turns a change into the call of the API that makes it, in Statuspage's names (F50, design appendix §D).
 *
 * @param change - the change, in the form in which it would be on record without the admin.
 * @param options - what else the admin is told.
 * @returns the call.
 */
export function toAdminCall(change: EmergencyFile, options: IAdminChangeOptions): IStatusAdminCall {
  const { action, incidentId } = change;
  if (action === EmergencyAction.setComponent) {
    const { componentId, status } = change.fields;
    return {
      method: 'PATCH',
      path: `/components/${encodeURIComponent(componentId)}`,
      body: { component: { status } },
    };
  }
  const body = { incident: toIncidentBody(change, options) };
  const path = `/incidents/${encodeURIComponent(incidentId ?? '')}`;
  if (action === EmergencyAction.openIncident || action === EmergencyAction.addDowntime) {
    return { method: 'POST', path: '/incidents', body };
  }
  return action === EmergencyAction.cancelDowntime
    ? { method: 'POST', path: `${path}/cancel`, body }
    : { method: 'PATCH', path, body };
}

/** @returns the object `incident`; what a change does not say is `undefined`, so JSON leaves it out. */
function toIncidentBody(
  change: Exclude<EmergencyFile, { action: EmergencyAction.setComponent }>,
  { isBackfilled, isTold }: IAdminChangeOptions,
): object {
  const fields: Partial<IOpenIncidentFields & IAddUpdateFields & IAddDowntimeFields> =
    change.fields;
  const { components, scheduledFor } = fields;
  const isDowntimeNew = change.action === EmergencyAction.addDowntime;
  const hasBegun = Date.parse(scheduledFor ?? '') <= Date.parse(change.at);
  const { inProgress, scheduled } = PublicEventState;
  const firstState = isDowntimeNew ? (hasBegun ? inProgress : scheduled) : undefined;
  return {
    name: fields.name,
    status: fields.state ?? statesByAction.get(change.action) ?? firstState,
    body: fields.message,
    components: components && Object.fromEntries(components.map(({ id, status }) => [id, status])),
    component_ids: fields.componentIds,
    scheduled_for: scheduledFor,
    scheduled_until: fields.scheduledUntil,
    started_at: fields.startedAt,
    backfilled: isBackfilled ? true : undefined,
    deliver_notifications: isTold,
  };
}
