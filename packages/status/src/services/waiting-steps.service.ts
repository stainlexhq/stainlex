import type { IClock } from '@stainlex/writer-kit';

import { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IStepReading } from '../interfaces/i-step-reading.js';
import type { IStepsWaitingNotice } from '../interfaces/i-team-notice.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { DowntimeStepPlanService } from './downtime-step-plan.service.js';
import { readBegunStandings, readDowntimeStanding } from './read-downtime-standing.function.js';

/** How long the gate may be shut before the team hears of it. It is shut for a moment at every start, and that is no news. */
const patienceMs = 5 * 60_000;

/** Finds the steps that are due and wait, because changes made without the admin are not taken in (F50, design part 1 §5.4). */
export class WaitingStepsService {
  private shutSince: number | null = null;

  /**
   * @param reader - reads the downtime.
   * @param plans - decides what is due.
   * @param gate - says whether anything may happen by itself now.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly plans: DowntimeStepPlanService,
    private readonly gate: ICatchUpGate,
    private readonly clock: IClock,
  ) {}

  /**
   * Lists the downtime whose steps wait, once for each step.
   *
   * @param pageId - the page.
   * @returns the notices; none while the gate is open, or not shut for long.
   */
  async listNotices(pageId: string): Promise<IStepsWaitingNotice[]> {
    if (await this.gate.isCaughtUp(pageId)) {
      this.shutSince = null;
      return [];
    }
    const nowMs = this.clock.now().getTime();
    this.shutSince ??= nowMs;
    if (nowMs - this.shutSince < patienceMs) return [];
    const standings = await readBegunStandings(this.reader, pageId, nowMs);
    return standings.flatMap((standing): IStepsWaitingNotice[] => {
      const { downtime, reminders, remindersJson } = standing;
      const steps = this.plans.listDueSteps(standing, nowMs);
      const lastDueAt = steps.at(-1)?.dueAt;
      if (lastDueAt === undefined || lastDueAt === reminders.waitingToldFor) return [];
      return [
        {
          ...{ kind: TeamNoticeKind.stepsWaiting, incidentId: downtime.id, name: downtime.name },
          ...{ steps, remindersJson },
          remindersAfter: { ...reminders, waitingToldFor: lastDueAt },
        },
      ];
    });
  }

  /**
   * Looks at one downtime, for its screen.
   *
   * @param pageId - the page.
   * @param downtimeId - the downtime.
   * @returns how it stands, the step that is due, and whether that step waits for the gate.
   */
  async readDueStep(pageId: string, downtimeId: string): Promise<IStepReading> {
    const standing = await readDowntimeStanding(this.reader, pageId, downtimeId);
    const nowMs = this.clock.now().getTime();
    const due = standing === null ? null : this.plans.findDueStep(standing, nowMs);
    const isWaiting = due !== null && !due.isHeld && !(await this.gate.isCaughtUp(pageId));
    return { standing, due, isWaiting };
  }
}
