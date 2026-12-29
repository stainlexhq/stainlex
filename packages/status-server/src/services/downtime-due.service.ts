import {
  DowntimeStep,
  type IDowntimeListEntry,
  joinNames,
  type WaitingStepsService,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IAdminMessage } from '../interfaces/i-admin-message.js';
import type { IDueAct } from '../interfaces/i-due-act.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { findDueAct } from './downtime-facts.function.js';

const { due: words } = downtimeWords;

/** The words of a message, by the step that is due. */
type StepWords = Record<DowntimeStep, Omit<IAdminMessage, 'tone'>>;

/** What the clock is about to do. */
const nextSteps: StepWords = {
  [DowntimeStep.start]: { title: words.startTitle, text: words.startsSoon },
  [DowntimeStep.end]: { title: words.endTitle, text: words.endsSoon },
};

/** What the clock would do if it had read the changes made without the admin. */
const waitingSteps: StepWords = {
  [DowntimeStep.start]: { title: words.waitingStartTitle, text: words.waitingStartText },
  [DowntimeStep.end]: { title: words.waitingEndTitle, text: words.waitingEndText },
};

/** Says what a passed time means now: what the clock is about to do, why it waits, or what a person has to do. */
export class DowntimeDueService {
  /** @param steps - looks at what the clock would do. */
  constructor(private readonly steps: Pick<WaitingStepsService, 'readDueStep'>) {}

  /**
   * Finds what follows from a planned time that has passed.
   *
   * @param view - the page, and now.
   * @param downtime - the downtime.
   * @returns what follows and who does it; `null` while no planned time has passed.
   */
  async findDue(
    { page, nowMs }: Pick<IIncidentScreenView, 'page' | 'nowMs'>,
    downtime: IDowntimeListEntry,
  ): Promise<IDueAct | null> {
    const act = findDueAct(downtime, nowMs);
    if (act === null) {
      return null;
    }
    const { due, standing, isWaiting } = await this.steps.readDueStep(page.id, downtime.id);
    if (due === null) {
      return { ...act, by: 'person' };
    }
    if (due.isHeld) {
      const title = describeFailing(standing?.failingNames ?? []);
      return { title, text: words.heldText, by: 'heldEnd' };
    }
    return isWaiting
      ? { ...waitingSteps[due.step], by: 'person' }
      : { ...nextSteps[due.step], by: 'clock' };
  }
}

function describeFailing(failingNames: readonly string[]): string {
  const names = joinNames(failingNames);
  return failingNames.length === 1 ? words.heldTitle(names) : words.heldTitleOfMany(names);
}
