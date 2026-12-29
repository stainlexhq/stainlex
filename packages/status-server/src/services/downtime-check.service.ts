import {
  type DowntimeWindowService,
  type IDowntime,
  type IDowntimeOverlap,
  IncidentState,
  type IReadWindow,
  type IStatusContentServices,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IDowntimeCheck } from '../interfaces/i-downtime-check.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IDowntimeValues } from '../interfaces/i-downtime-values.js';
import type { ISentDowntimeForm } from '../interfaces/i-sent-downtime-form.js';
import { isStartChanged, listOfferedComponents } from './downtime-values.function.js';

const { errors: words } = downtimeWords;

/** Checks the form of a downtime: what is wrong, what the person is asked first, and what it overlaps with (F50, SP-52). */
export class DowntimeCheckService {
  /**
   * @param windows - reads the window.
   * @param content - finds the overlaps.
   */
  constructor(
    private readonly windows: DowntimeWindowService,
    private readonly content: IStatusContentServices,
  ) {}

  /**
   * Describes the values of a form that nobody has sent.
   *
   * @param view - the page, and the person's zone.
   * @param values - the values.
   * @param downtime - the downtime it changes; `null` for a new one.
   * @returns how they are read, without a complaint about what is still empty.
   */
  async describeValues(
    view: IDowntimeScreenView,
    values: IDowntimeValues,
    downtime: IDowntime | null,
  ): Promise<IDowntimeCheck> {
    const reading = this.windows.readWindow(values, view.zone.zoneId, view.page.timeZone);
    return {
      reading,
      errors: new Map(),
      overlaps: await this.listOverlaps(view, values, reading.window, downtime),
      isPerhapsRunning: downtime === null && isUnderWay(reading.window),
      ...{ isTimeAsked: false, isHeld: false },
    };
  }

  /**
   * Checks a sent form.
   *
   * @param view - the page, and the zone the form was typed in.
   * @param sent - the form.
   * @param downtime - the downtime it changes; `null` for a new one.
   * @returns everything that is wrong or asked. Without the browser's help nobody has seen how the window was read or what
   *   it overlaps with, so both are shown once before anything is saved.
   */
  async checkForm(
    view: IDowntimeScreenView,
    sent: ISentDowntimeForm,
    downtime: IDowntime | null,
  ): Promise<IDowntimeCheck> {
    const described = await this.describeValues(view, sent.values, downtime);
    const { reading, overlaps } = described;
    const errors = new Map([
      ...checkTexts(view, sent.values),
      ...reading.errors,
      ...checkTimes(reading.window, sent, downtime),
    ]);
    const isPerhapsRunning = described.isPerhapsRunning && !sent.isRunning;
    const isWrong = errors.size > 0 || reading.question !== null;
    const isTimeAsked = !isWrong && !isPerhapsRunning && reading.readBack !== sent.readBack;
    const isOverlapNew = overlaps.some(({ id }) => !sent.seenOverlapIds.includes(id));
    const isHeld = [isWrong, isPerhapsRunning, isTimeAsked, isOverlapNew].some(Boolean);
    return { ...described, errors, isPerhapsRunning, isTimeAsked, isHeld };
  }

  private listOverlaps(
    { page }: IDowntimeScreenView,
    { parts }: IDowntimeValues,
    window: IReadWindow | null,
    downtime: IDowntime | null,
  ): Promise<IDowntimeOverlap[]> {
    if (window === null || parts === '') {
      return Promise.resolve([]);
    }
    const planned = {
      scheduledFor: Date.parse(window.start.moment),
      scheduledUntil: Date.parse(window.end.moment),
      componentIds: parts.split(' '),
    };
    return this.content.downtimeOverlaps.listOverlaps(page.id, planned, downtime?.id ?? null);
  }
}

/** @returns whether a window has begun and is not over. */
function isUnderWay(window: IReadWindow | null): boolean {
  return window !== null && window.start.isPast && !window.end.isPast;
}

/** @returns what is wrong with the texts and the components, by the name of the field. */
function checkTexts(
  { components }: IDowntimeScreenView,
  { name, message, parts }: IDowntimeValues,
): ReadonlyMap<string, string> {
  const { nameMissing, nameTooLong, messageTooLong } = incidentWords.errors;
  const isAnyOffered = listOfferedComponents(components, '').length > 0;
  const faults: ReadonlyArray<readonly [boolean, string, string]> = [
    [name === '', 'name', nameMissing],
    [name.length > incidentTextLimits.name, 'name', nameTooLong],
    [message.length > incidentTextLimits.message, 'message', messageTooLong],
    // A page without components can still announce downtime.
    [parts === '' && isAnyOffered, 'part', words.partMissing],
  ];
  return new Map(faults.flatMap(([isWrong, field, text]) => (isWrong ? [[field, text]] : [])));
}

/** @returns what is wrong with a window that was read: a time that has passed can be no plan. */
function checkTimes(
  window: IReadWindow | null,
  sent: ISentDowntimeForm,
  downtime: IDowntime | null,
): ReadonlyMap<string, string> {
  if (window === null) {
    return new Map();
  }
  return downtime === null
    ? new Map(window.end.isPast ? [['startTime', words.over]] : [])
    : checkChangedTimes(window, sent, downtime);
}

/** @returns what is wrong with a new start or length of a downtime that is on the page. */
function checkChangedTimes(
  window: IReadWindow,
  sent: ISentDowntimeForm,
  downtime: IDowntime,
): ReadonlyMap<string, string> {
  const hasNewStart = downtime.state === IncidentState.scheduled && isStartChanged(sent);
  if (hasNewStart && window.start.isPast) {
    return new Map([['startTime', words.startPassed]]);
  }
  const hasNewEnd = sent.values.length !== sent.seen.length;
  return new Map(hasNewEnd && window.end.isPast ? [['length', words.endPassed]] : []);
}
