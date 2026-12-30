import type { IClock, IRandom } from '@stainlex/writer-kit';

import { emergencyFileVersion } from '../constants/emergency-file-version.constant.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { isOpeningAction } from './emergency-fields.function.js';
import { resolveFileTime } from './emergency-file.service.js';
import type { EmergencyMergeService } from './emergency-merge.service.js';
import { createStatusId } from './status-id.function.js';

/**
 * Works out what a change does to a page that somebody else keeps (F50, design appendix §C, `--dry-run` through the admin).
 *
 * @remarks
 * It takes the rules of writing without the admin, so both ways to make a change show a person the same. It reads and writes
 * nothing.
 */
export class ChangeRehearsalService {
  /**
   * @param merges - puts a change on a page.
   * @param clock - the only source of now.
   * @param random - for the ids.
   * @param generator - the version of stainlex.
   */
  constructor(
    private readonly merges: Pick<EmergencyMergeService, 'merge'>,
    private readonly clock: IClock,
    private readonly random: IRandom,
    private readonly generator: string,
  ) {}

  /**
   * Describes a change in the form in which it would be on record without the admin.
   *
   * @param request - what is asked for.
   * @param model - the page as it is.
   * @returns the change, with an id of its own. With that id the admin makes it once, however often it is sent.
   */
  describeChange({ change, incidentId }: IEmergencyRequest, model: ISiteModel): EmergencyFile {
    const atMs = resolveFileTime({ files: [], model }, incidentId, this.clock.now().getTime());
    return {
      ...{ schemaVersion: emergencyFileVersion, id: createStatusId(this.random) },
      ...{ at: new Date(atMs).toISOString(), generator: this.generator, pageId: model.page.id },
      incidentId: isOpeningAction(change.action) ? createStatusId(this.random) : incidentId,
      ...change,
    };
  }

  /**
   * Makes the page as it would be with a change.
   *
   * @param change - the change.
   * @param model - the page as it is.
   * @returns the page.
   * @throws {ChangeRefusedException} when the change does not fit the page.
   * @throws {TargetMissingException} when its incident or a component is not on the page.
   */
  rehearse(change: EmergencyFile, model: ISiteModel): ISiteModel {
    const nowMs = this.clock.now().getTime();
    const merge = this.merges.merge({ model, nowMs, files: [change], storedIds: [change.id] });
    const refusal = merge.refusals.get(change.id);
    if (refusal !== undefined) throw refusal;
    return merge.model;
  }

  /**
   * Makes the page as it would be with an incident that is over. Its components show what they showed before.
   *
   * @param change - an `openIncident` that says when the trouble began, which is also when it ended.
   * @param model - the page as it is.
   * @returns the page.
   * @throws as {@link rehearse} does.
   */
  rehearsePast(change: EmergencyFile, model: ISiteModel): ISiteModel {
    if (change.action !== EmergencyAction.openIncident) {
      throw new Error(`"${change.action}" cannot be in the past.`);
    }
    const fields = { ...change.fields, state: IncidentState.investigating };
    const { events } = this.rehearse({ ...change, fields }, model);
    const opened = events.find(({ id }) => id === change.incidentId);
    return {
      ...model,
      events: [...(opened === undefined ? [] : [toPastEvent(opened)]), ...model.events],
    };
  }
}

/** @returns an incident as one that ended when it began. */
function toPastEvent(event: ISiteEvent): ISiteEvent {
  const { startedAtMs, updates } = event;
  const state = PublicEventState.resolved;
  return {
    ...{ ...event, state, resolvedAtMs: startedAtMs },
    updates: updates.map((update) => ({ ...update, state, displayAtMs: startedAtMs })),
  };
}
