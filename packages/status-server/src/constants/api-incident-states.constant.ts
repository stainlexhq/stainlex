import { IncidentState } from '@stainlex/status';

const { investigating, identified, monitoring, resolved } = IncidentState;
const { scheduled, inProgress, verifying, completed, cancelled } = IncidentState;

/**
 * The states of planned downtime that a call can name. Statuspage has none for a cancelled one, so there is a call of ours.
 */
export const apiDowntimeStates: readonly IncidentState[] = [
  ...[scheduled, inProgress, verifying, completed],
];

/** The states a call can name: the `status` of `Incident` in the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29). */
export const apiEventStates: readonly IncidentState[] = [
  ...[investigating, identified, monitoring, resolved],
  ...apiDowntimeStates,
];

/**
 * Which states each list of incidents holds, by the address of the list.
 *
 * @remarks
 * The reference says no more than their names. UNCONFIRMED: that they hold what the public lists of nearly the same names
 * do (raw 15 §9.1): `unresolved` the incidents that are not over, `scheduled` all planned downtime, `upcoming` what is still
 * to come and `active_maintenance` what is going on.
 */
export const apiIncidentLists: Readonly<Record<string, readonly IncidentState[]>> = {
  '/incidents/unresolved': [investigating, identified, monitoring],
  '/incidents/scheduled': [...apiDowntimeStates, cancelled],
  '/incidents/upcoming': [scheduled],
  '/incidents/active_maintenance': [inProgress, verifying],
};

/** The states of the incidents and the downtime the API gives at all: those that readers can see. */
export const apiPublicStates: readonly IncidentState[] = [...apiEventStates, cancelled];
