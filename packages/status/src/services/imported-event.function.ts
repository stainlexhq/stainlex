import { claimingStates } from '../constants/claiming-states.constant.js';
import { silentTelling } from '../constants/silent-telling.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { DowntimeStep } from '../enums/downtime-step.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IImportedDowntime, IImportedIncident } from '../interfaces/i-imported-event.js';
import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { ITeamReminders } from '../interfaces/i-team-reminders.js';
import { describeDowntimeParts } from './downtime-fields.function.js';
import { resolveDowntimeTimeline } from './downtime-timeline.function.js';
import type { IncidentImpactService } from './incident-impact.service.js';
import { resolveIncidentTimeline } from './incident-timeline.function.js';

/**
 * More hours than an incident is ever open: the team is reminded of one only after more hours than it was told of. So of an
 * imported one it never is, unless somebody resolves it here and opens it again.
 */
const everyHour = Number.MAX_SAFE_INTEGER;

/**
 * Works out an incident from what an import brings of it (F50, design part 3 §13).
 *
 * @param imported - the incident.
 * @param pageComponentIds - the components on the page.
 * @param impacts - works out how bad it is, by the rules that every later change goes by.
 * @returns the incident as this page would have it, had its updates been written here.
 */
export function toIncidentRecord(
  imported: IImportedIncident,
  pageComponentIds: ReadonlySet<string>,
  impacts: IncidentImpactService,
): IImportedEventRecord {
  const { isPostmortemUnproven = false, postmortem, startedAt } = imported;
  const { claims, saidStatuses, ...standing } = resolveIncidentTimeline(
    startedAt,
    toUpdates(imported, pageComponentIds),
  );
  const ownImpact = impacts.resolveIncidentImpact(saidStatuses, standing.resolvedAt !== null);
  const event = { ...toCommonParts(imported), startedAt, ...standing };
  return {
    kind: EventKind.incident,
    event: { ...event, impactOverride: keepImpact(event, ownImpact) },
    ...{ claims, postmortem, isPostmortemUnproven, reminders: toIncidentReminders(event) },
  };
}

/**
 * Works out a planned downtime from what an import brings of it, as {@link toIncidentRecord} does. Subscribers hear nothing of it
 * by themselves, whatever was switched on in the old page.
 *
 * @param imported - the downtime.
 * @param pageComponentIds - the components on the page.
 * @returns the downtime.
 */
export function toDowntimeRecord(
  imported: IImportedDowntime,
  pageComponentIds: ReadonlySet<string>,
): IImportedEventRecord {
  const { claimedIds, name, scheduledFor, scheduledUntil } = imported;
  const componentIds = imported.componentIds.filter((id) => pageComponentIds.has(id));
  const downtime: IDowntime = {
    ...{ ...toCommonParts(imported), state: IncidentState.scheduled, isBackfilled: false },
    ...{ startedAt: scheduledFor, monitoringAt: null, resolvedAt: null },
    updates: toUpdates(imported, pageComponentIds),
    ...describeDowntimeParts({
      ...{ name, scheduledFor, scheduledUntil, componentIds },
      ...{ isStartAutomatic: imported.isStartAutomatic, isEndAutomatic: imported.isEndAutomatic },
      isClaimingComponents: claimedIds.length > 0,
      isReleasingComponents: imported.isReleasingComponents,
      ...silentTelling,
    }),
    components: componentIds.map((id) => ({
      id,
      status: claimedIds.includes(id)
        ? ComponentStatus.underMaintenance
        : ComponentStatus.operational,
    })),
  };
  const { claims, ...standing } = resolveDowntimeTimeline(downtime);
  const event = { ...downtime, ...standing };
  return {
    kind: EventKind.maintenance,
    event: { ...event, impactOverride: keepImpact(event, IncidentImpact.maintenance) },
    ...{ claims, postmortem: null, reminders: toDowntimeReminders(event) },
  };
}

/** @returns what both kinds have as the old page had it. */
function toCommonParts({
  createdAt,
  id,
  impact,
  impactOverride,
  metadataJson,
  name,
  updatedAt,
}: IImportedIncident | IImportedDowntime): Omit<
  IIncident,
  'state' | 'startedAt' | 'isBackfilled' | 'monitoringAt' | 'resolvedAt' | 'components' | 'updates'
> {
  return {
    ...{ id, name, impact, impactOverride, metadataJson, createdAt, updatedAt },
    ...{ origin: IncidentOrigin.import, isAutomatic: false, publishedAt: createdAt },
  };
}

/** @returns the updates, of which nobody is to be told, without the components that are not on the page. */
function toUpdates(
  { updates }: Pick<IImportedIncident, 'updates'>,
  pageComponentIds: ReadonlySet<string>,
): IIncidentUpdate[] {
  return updates.map((update) => ({
    ...update,
    components: update.components.filter(({ id }) => pageComponentIds.has(id)),
    ...{ editedAt: null, isPublic: true, isTellingWanted: false },
  }));
}

/**
 * @returns the impact that somebody set by hand. When what is over would get another one here, that of the old page counts as set
 *   by hand: else the first correction of a typing error would change it.
 */
function keepImpact(
  { impact, impactOverride, resolvedAt }: IIncident,
  ownImpact: IncidentImpact,
): IncidentImpact | null {
  const isOtherwise = resolvedAt !== null && impact !== ownImpact;
  return impactOverride ?? (isOtherwise ? impact : null);
}

/** @returns that the team was reminded of an open incident for as long as it is open; `null` for one that is over. */
function toIncidentReminders({ state, updates }: IIncident): ITeamReminders | null {
  if (!claimingStates.includes(state)) return null;
  const lastEnd = updates.findLast((update) => update.state === IncidentState.resolved);
  const openTimes = updates
    .filter((update) => claimingStates.includes(update.state))
    .filter(({ displayAt }) => displayAt >= (lastEnd?.displayAt ?? 0))
    .map(({ createdAt }) => createdAt);
  return { open: [everyHour], openSince: Math.min(...openTimes) };
}

/**
 * @returns that the team knows of the planned start and of the steps. Only when checks here still fail at its end does the team
 *   hear of it, because somebody has to decide then. One that is moved here is announced like any other.
 */
function toDowntimeReminders({ resolvedAt, scheduledFor }: IDowntime): ITeamReminders | null {
  if (resolvedAt !== null) return null;
  return { startToldFor: scheduledFor, missedTold: Object.values(DowntimeStep) };
}
