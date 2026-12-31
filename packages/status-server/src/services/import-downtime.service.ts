import { ComponentStatus, type IImportedDowntime, IncidentState } from '@stainlex/status';

import { importProblemWords } from '../constants/import-problem-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type {
  IImportEventParts,
  IImportProblem,
  IImportTarget,
} from '../interfaces/i-import-writing.js';
import type { IStagedIncident } from '../interfaces/i-staged-documents.js';
import { findImportSource } from './find-import-source.function.js';
import { toImportRequest } from './import-request.function.js';
import { rebuildImportedSpans } from './import-spans.function.js';
import {
  hasUpdates,
  isMaintenance,
  toImportedParts,
  toImportedState,
  toImportedUpdates,
} from './imported-event-parts.function.js';
import { toKeptProblems } from './kept-problems.function.js';

const { cancelled, completed, inProgress, scheduled, verifying } = IncidentState;

/** What Statuspage calls the two statuses that count here. */
const [operational, underMaintenance]: readonly string[] = [
  ComponentStatus.operational,
  ComponentStatus.underMaintenance,
];

/** The states in which a downtime is going on. */
const runningStates: readonly string[] = [inProgress, verifying];

/**
 * Brings the planned maintenances over, which are called planned downtime here (F50, design part 3 §13).
 *
 * @remarks
 * What is still to come starts and ends here at its time, by the switches it had. **Subscribers hear nothing of it by themselves,**
 * whatever was switched on: somebody can switch that on again here.
 */
export class ImportDowntimeService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportEventParts) {}

  /**
   * Writes the downtime, after the components.
   *
   * @param target - the import, and the page here.
   * @returns the maintenances of which something stays behind, and those that stay as they are here.
   */
  async write({
    beforeBatch,
    importId,
    pageId,
  }: IImportTarget): Promise<readonly IImportProblem[]> {
    const { eventImports, random, staging } = this.parts;
    const { postmortemOfDowntime } =
      importSourceWords[await findImportSource(staging, importId)].problems;
    const problems: IImportProblem[] = [];
    const { incident: kind } = ImportItemKind;
    for await (const batch of staging.readBatches(
      importId,
      kind,
      importRules.eventBatchSize,
      beforeBatch,
    )) {
      const maintenances = batch
        .map(({ document }) => document)
        .filter((one) => isMaintenance(one) && hasUpdates(one));
      if (maintenances.length === 0) continue;
      const downtimes = maintenances.map((maintenance) => this.toDowntime(maintenance));
      const kept = await eventImports.writeDowntimes(toImportRequest(random, pageId), downtimes);
      problems.push(
        ...toKeptProblems(kept, downtimes, importProblemWords.keptDowntime),
        ...maintenances
          .filter(({ postmortem_published_at }) => postmortem_published_at !== null)
          .map(({ name }) => ({ name, text: postmortemOfDowntime })),
      );
    }
    await rebuildImportedSpans(this.parts, pageId, beforeBatch);
    return problems;
  }

  /** @returns a maintenance as our page has it. */
  private toDowntime(maintenance: IStagedIncident): IImportedDowntime {
    const { components, scheduled_for, scheduled_until } = maintenance;
    const parts = toImportedParts(maintenance);
    const state = resolveState(maintenance);
    const scheduledFor = scheduled_for === null ? parts.createdAt : Date.parse(scheduled_for);
    return {
      ...{ ...parts, updates: toImportedUpdates(maintenance, state, this.parts.texts) },
      scheduledFor,
      scheduledUntil: scheduled_until === null ? scheduledFor : Date.parse(scheduled_until),
      componentIds: components.map(({ id }) => id),
      claimedIds: listClaimed(maintenance, state),
      isStartAutomatic: maintenance.scheduled_auto_in_progress,
      isEndAutomatic: maintenance.scheduled_auto_completed,
      isReleasingComponents: maintenance.auto_transition_to_operational_state !== false,
    };
  }
}

/** @returns the state it is in. Statuspage has none for a cancelled one: it is completed before it could begin (raw 18 §5). */
function resolveState({
  incident_updates: updates,
  resolved_at,
  scheduled_for,
  status,
}: IStagedIncident): IncidentState {
  const state = toImportedState(status, scheduled);
  const hasBegun = updates.some((update) => runningStates.includes(update.status));
  const isEndedBefore =
    resolved_at !== null && Date.parse(resolved_at) < Date.parse(scheduled_for ?? '');
  return state === completed && isEndedBefore && !hasBegun ? cancelled : state;
}

/**
 * @returns the components it shows as "under maintenance": of one to come all, unless that is switched off; of one that is going on
 *   those that are so now, and those that it said were and that have failed since, which are so again when that is over; of one that
 *   is over those that it said were.
 */
function listClaimed(maintenance: IStagedIncident, state: IncidentState): readonly string[] {
  const { auto_transition_to_maintenance_state: isClaiming, components } = maintenance;
  if (state === scheduled) return isClaiming === false ? [] : components.map(({ id }) => id);
  const saidIds = listSaid(maintenance);
  return components
    .filter(({ id, status }) =>
      runningStates.includes(state)
        ? status === underMaintenance || (status !== operational && saidIds.has(id))
        : saidIds.has(id),
    )
    .map(({ id }) => id);
}

/** @returns the components that a maintenance said were "under maintenance" while it was going on. */
function listSaid({ incident_updates: updates }: IStagedIncident): ReadonlySet<string> {
  const changes = updates
    .filter(({ status }) => runningStates.includes(status))
    .flatMap(({ affected_components }) => affected_components ?? []);
  return new Set(
    changes.filter(({ new_status }) => new_status === underMaintenance).map(({ code }) => code),
  );
}
