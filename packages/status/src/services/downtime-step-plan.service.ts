import { claimingStates } from '../constants/claiming-states.constant.js';
import { clockTimes } from '../constants/clock-times.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { DowntimeStep } from '../enums/downtime-step.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { StepNotDueException } from '../exceptions/step-not-due.exception.js';
import type { IDecidedUpdate } from '../interfaces/i-decided-update.js';
import type { IDowntimeStanding, IDueStep } from '../interfaces/i-downtime-standing.js';
import { toEndConditions } from './read-downtime-standing.function.js';

const { events: words } = pageWords;

/**
 * Decides which step of the clock a downtime asks for, and what is put on record (F50, design part 2 §8.2).
 *
 * @remarks
 * Pure: it is given the downtime as it is. The same rules serve the write itself, the message to the team and the screen.
 */
export class DowntimeStepPlanService {
  /**
   * Finds the step that is due.
   *
   * @remarks
   * Who starts a downtime by hand after its planned end wants it to run, so the clock does not end it. Its end is due again
   * when it is given more time.
   *
   * @param standing - the downtime as it is.
   * @param nowMs - now.
   * @returns the step; `null` when the clock has nothing to do.
   */
  findDueStep(standing: IDowntimeStanding, nowMs: number): IDueStep | null {
    const { state, steps } = standing.downtime;
    const { start, end } = steps;
    if (state === IncidentState.scheduled && start.isOn) {
      return start.dueAt <= nowMs
        ? { step: DowntimeStep.start, dueAt: start.dueAt, isHeld: false }
        : null;
    }
    if (!end.isOn || end.dueAt > nowMs || !isEndWanted(standing)) return null;
    const isHeld = state !== IncidentState.scheduled && standing.failingNames.length > 0;
    return { step: DowntimeStep.end, dueAt: end.dueAt, isHeld };
  }

  /**
   * Finds the steps that the clock would take one after the other.
   *
   * @param standing - the downtime as it is.
   * @param nowMs - now.
   * @returns the steps, in their order; none while checks still fail at the end.
   */
  listDueSteps(standing: IDowntimeStanding, nowMs: number): IDueStep[] {
    const next = this.findDueStep(standing, nowMs);
    if (next === null || next.isHeld) return [];
    const { end } = standing.downtime.steps;
    const isEndDueToo = next.step === DowntimeStep.start && end.isOn && end.dueAt <= nowMs;
    return isEndDueToo
      ? [next, { step: DowntimeStep.end, dueAt: end.dueAt, isHeld: false }]
      : [next];
  }

  /**
   * Works out what a step puts on record.
   *
   * @remarks
   * It has its planned time, also when nobody was there to take it then; the text says only what is known. Only an end that
   * waited for the checks has the present time: until now the page said "in progress", and that was true. Of a step that comes
   * more than 15 minutes late nobody is told: it is no news any more. Nor of one that was due before the page was restored: the
   * page did not have it, but the lost server has perhaps told people, while the public store took nothing.
   *
   * @param standing - the downtime as the write reads it.
   * @param step - the step that was found due before the write.
   * @param nowMs - the time of the write.
   * @returns the update, and what must still hold when it is written.
   * @throws {StepNotDueException} when the downtime does not ask for this step any more.
   */
  planStep(standing: IDowntimeStanding, step: DowntimeStep, nowMs: number): IDecidedUpdate {
    const due = this.findDueStep(standing, nowMs);
    if (due?.step !== step || due.isHeld) throw new StepNotDueException();
    const { dueAt } = due;
    if (step === DowntimeStep.end) return planEnd(standing, dueAt, nowMs);
    const isMissed = isStepMissed(dueAt, nowMs);
    const { isTellingStart } = standing.downtime.steps.telling;
    const isTellingWanted = !isMissed && isTellingStart && !isDueBeforeRestore(standing, dueAt);
    const message = isMissed ? words.maintenanceStartPassed : undefined;
    return { fields: { displayAt: dueAt, message, isTellingWanted }, conditions: [] };
  }
}

/** @returns what the end puts on record, and what must still hold when it is written. */
function planEnd(standing: IDowntimeStanding, dueAt: number, nowMs: number): IDecidedUpdate {
  const { state, steps } = standing.downtime;
  const isMissed = isStepMissed(dueAt, nowMs);
  const { isTellingEnd } = steps.telling;
  const isTellingWanted = !isMissed && isTellingEnd && !isDueBeforeRestore(standing, dueAt);
  if (state === IncidentState.scheduled) {
    // It never showed anything about its components, so whether they fail does not matter.
    const fields = { displayAt: dueAt, message: words.maintenanceTimeOver, isTellingWanted };
    return { fields, conditions: [] };
  }
  const conditions = toEndConditions(standing);
  if (standing.reminders.endHeldFor === dueAt) {
    // It comes now and is news, also after a restore: people wait to hear that it is over.
    return { fields: { isTellingWanted: isTellingEnd }, conditions };
  }
  const message = isMissed ? words.maintenanceTimeOver : undefined;
  return { fields: { displayAt: dueAt, message, isTellingWanted }, conditions };
}

/** @returns whether a step is taken so late that nobody was there at its time. */
export function isStepMissed(dueAt: number, takenAt: number): boolean {
  return takenAt - dueAt > clockTimes.missedAfterMs;
}

/** @returns whether a step was due when the server that is lost may still have taken it. */
function isDueBeforeRestore({ restoredAt }: IDowntimeStanding, dueAt: number): boolean {
  return restoredAt !== null && dueAt <= restoredAt;
}

/** @returns whether the planned end of a downtime still means something for the state it is in. */
function isEndWanted({ downtime, isStartedByClock }: IDowntimeStanding): boolean {
  const { state, steps, updates } = downtime;
  if (state === IncidentState.scheduled) return true;
  const start = updates.find((update) => claimingStates.includes(update.state));
  if (start === undefined || !claimingStates.includes(state)) return false;
  return isStartedByClock || start.displayAt < steps.end.dueAt;
}
