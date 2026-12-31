import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { DowntimeStep } from '../enums/downtime-step.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { EditedMeanwhileException } from '../exceptions/edited-meanwhile.exception.js';
import { StepNotDueException } from '../exceptions/step-not-due.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeStanding } from '../interfaces/i-downtime-standing.js';
import type { ITimeStepParts } from '../interfaces/i-time-step-parts.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import {
  readBegunStandings,
  readDowntimeStanding,
  toClockChangeId,
} from './read-downtime-standing.function.js';

/** The state each step goes to. */
const statesAfter: Record<DowntimeStep, IncidentState> = {
  [DowntimeStep.start]: IncidentState.inProgress,
  [DowntimeStep.end]: IncidentState.completed,
};

/**
 * Starts and ends planned downtime by itself (F50, design part 2 §8.2; SP-57, SP-58).
 *
 * @remarks
 * What is due is decided again inside each write, on the downtime as it is then. So a cancellation, more time or a person
 * who was faster always wins, and of two servers one takes the step. A server that was off takes the steps it missed, one
 * after the other.
 */
export class TimeStepsService {
  /**
   * @param reader - reads the downtime.
   * @param parts - what changes it, and what is asked before.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly parts: ITimeStepParts,
  ) {}

  /**
   * Takes every step that is due.
   *
   * @param pageId - the page.
   * @returns the ids of the downtime that a step on record has not moved, once each was looked at: only a person can put it right.
   *   When one of them failed, the others are done first, and then it rejects.
   */
  async takeDueSteps(pageId: string): Promise<readonly string[]> {
    const failures: unknown[] = [];
    const unmovedIds: string[] = [];
    for (const standing of await readBegunStandings(this.reader, pageId, this.readNow())) {
      try {
        if (!(await this.takeStepsOf(pageId, standing))) unmovedIds.push(standing.downtime.id);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
    return unmovedIds;
  }

  /**
   * Takes the steps of one downtime until none is due.
   *
   * @remarks
   * Each step is made once in the life of a downtime. When something has put the downtime back since, the step counts as taken and
   * is due again: without the look at the state this would never end.
   *
   * @returns whether each step moved it.
   */
  private async takeStepsOf(pageId: string, first: IDowntimeStanding): Promise<boolean> {
    const { id } = first.downtime;
    let standing: IDowntimeStanding | null = first;
    while (standing !== null) {
      const step = await this.findStep(pageId, standing);
      if (step === null || !(await this.takeStep(pageId, id, step))) return true;
      const { state }: IDowntime = standing.downtime;
      standing = await readDowntimeStanding(this.reader, pageId, id);
      if (standing?.downtime.state === state) return false;
    }
    return true;
  }

  /** @returns the step to take now; `null` when none is due, or the clock may not take it yet. */
  private async findStep(
    pageId: string,
    standing: IDowntimeStanding,
  ): Promise<DowntimeStep | null> {
    const { plans, reminders, gate } = this.parts;
    const due = plans.findDueStep(standing, this.readNow());
    if (due === null) return null;
    if (due.isHeld) {
      await reminders.noteEndHeld(standing, due.dueAt);
      return null;
    }
    return (await gate.isCaughtUp(pageId)) ? due.step : null;
  }

  /** @returns whether the step is on record; not when something else came first, which the next run looks at. */
  private async takeStep(pageId: string, id: string, step: DowntimeStep): Promise<boolean> {
    const { downtimes, plans } = this.parts;
    const actor = { kind: ChangeActorKind.clock, id: null };
    const request = {
      seenRevision: null,
      change: { id: toClockChangeId(id, step), pageId, actor },
    };
    try {
      await downtimes.moveAsDecided(request, id, statesAfter[step], async ({ reader, atMs }) => {
        const standing = await readDowntimeStanding(reader, pageId, id);
        if (standing === null) throw new TargetMissingException(ChangeTargetKind.incident);
        return plans.planStep(standing, step, atMs);
      });
      return true;
    } catch (error) {
      if (isOvertaken(error)) return false;
      throw error;
    }
  }

  private readNow(): number {
    return this.parts.clock.now().getTime();
  }
}

/** @returns whether a step was not taken because something else came first. */
function isOvertaken(error: unknown): boolean {
  return (
    error instanceof StepNotDueException ||
    error instanceof TargetMissingException ||
    error instanceof EditedMeanwhileException
  );
}
