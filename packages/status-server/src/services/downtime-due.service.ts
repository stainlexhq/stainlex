import {
  DowntimeStep,
  type IDowntime,
  type IDowntimeStanding,
  type IStepReading,
  joinNames,
  type WaitingStepsService,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderMessage } from './admin-message.function.js';
import { isEnded, isRunning } from './downtime-facts.function.js';
import type { DowntimeTapService } from './downtime-tap.service.js';
import type { SafeHtml } from './safe-html.function.js';

const { due: words } = downtimeWords;

/** What stands above the panels of a downtime because a planned time has passed (F50, design part 2 §8.2). */
export interface IDueMessage {
  /** The message; empty while no planned time has passed. */
  message: SafeHtml | string;
  /** Whether it has the buttons to finish and to give more time itself. */
  hasButtons: boolean;
}

/** Says what a passed time means now: what the clock is about to do, why it waits, or what a person has to do. */
export class DowntimeDueService {
  /**
   * @param steps - looks at what the clock would do.
   * @param taps - draws the buttons for downtime that cannot be finished yet.
   */
  constructor(
    private readonly steps: Pick<WaitingStepsService, 'readDueStep'>,
    private readonly taps: DowntimeTapService,
  ) {}

  /**
   * Draws the message.
   *
   * @param view - who looks. A reader can do nothing about it and gets none.
   * @param downtime - the downtime.
   * @returns the message, and whether it has the buttons.
   */
  async renderDue(view: IDowntimeScreenView, downtime: IDowntime): Promise<IDueMessage> {
    if (!view.isEditor || !isStartPassed(view, downtime)) {
      return { message: '', hasButtons: false };
    }
    const reading = await this.steps.readDueStep(view.page.id, downtime.id);
    const { due, standing } = reading;
    if (due?.isHeld === true && standing !== null) {
      return { message: this.renderHeld(view, standing), hasButtons: true };
    }
    const text = due === null ? describePassed(view, downtime) : describeStep(reading, due.step);
    return { message: text === null ? '' : renderAsk(text), hasButtons: false };
  }

  private renderHeld(
    view: IDowntimeScreenView,
    { downtime, failingNames }: IDowntimeStanding,
  ): SafeHtml {
    const names = joinNames(failingNames);
    const title = failingNames.length === 1 ? words.heldTitle(names) : words.heldTitleOfMany(names);
    return this.taps.renderHeld(view, downtime, title);
  }
}

/** The words of a message. */
interface IDueText {
  title: string;
  text: string;
}

function renderAsk(text: IDueText): SafeHtml {
  return renderMessage({ tone: 'ask', ...text });
}

/** @returns whether a downtime that is not over should have begun by now. */
function isStartPassed({ nowMs }: IDowntimeScreenView, downtime: IDowntime): boolean {
  return !isEnded(downtime) && downtime.scheduledFor <= nowMs;
}

/** @returns what the clock does about a passed time, or what it waits for. */
function describeStep({ isWaiting }: IStepReading, step: DowntimeStep): IDueText {
  if (step === DowntimeStep.start) {
    return isWaiting
      ? { title: words.waitingStartTitle, text: words.waitingStartText }
      : { title: words.startTitle, text: words.startsSoon };
  }
  return isWaiting
    ? { title: words.waitingEndTitle, text: words.waitingEndText }
    : { title: words.endTitle, text: words.endsSoon };
}

/** @returns what a person has to do about a passed time, where the clock does nothing; `null` for nothing. */
function describePassed({ nowMs }: IDowntimeScreenView, downtime: IDowntime): IDueText | null {
  const isOver = downtime.scheduledUntil <= nowMs;
  if (isRunning(downtime)) {
    return isOver ? { title: words.endTitle, text: words.endText } : null;
  }
  return isOver
    ? { title: words.overTitle, text: words.overText }
    : { title: words.startTitle, text: words.startText };
}
