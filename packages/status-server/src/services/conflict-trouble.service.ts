import { type EmergencyConflictService, LeaseName, StatusConfigPart } from '@stainlex/status';

import { conflictWords } from '../constants/conflict-words.constant.js';
import { ServerJob } from '../enums/server-job.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { describeConflict } from './conflict-title.function.js';
import type { TeamAlertService } from './team-alert.service.js';

/**
 * Tells the team of changes made without the admin that did not fit and wait for a person (F50, design part 1 §5.4), and that they
 * are settled: once of each.
 *
 * @remarks
 * It goes by the database, so a change that was found by a pass that failed later, or before a restart, is told of too. It has a loop
 * and a lease of its own: a mail server can take minutes, and nothing that readers get may wait for it.
 */
export class ConflictTroubleService implements ITickPart {
  readonly leaseName = LeaseName.conflictTrouble;

  readonly configPart = ServerJob.conflictTrouble;

  /**
   * @param conflicts - finds the changes that did not fit.
   * @param alerts - tells the team of each once.
   */
  constructor(
    private readonly conflicts: Pick<EmergencyConflictService, 'list'>,
    private readonly alerts: Pick<TeamAlertService, 'tellTroubles'>,
  ) {}

  /** Tells what the team does not know yet. What nobody heard is told again. */
  async run(): Promise<void> {
    const conflicts = await this.conflicts.list();
    const troubles = conflicts.map((conflict) => ({
      code: 'Status/EmergencyConflict',
      subject: `${describeConflict(conflict)} (${conflict.id})`,
      reason: conflictWords.reason(conflict.reason),
    }));
    // Under the name of publishing, by which Home and the doctor know that it is in the list of what waits.
    await this.alerts.tellTroubles(StatusConfigPart.publishing, troubles, []);
  }

  /** Keeps nothing: the log and the team have it, and the next minute tries again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }
}
