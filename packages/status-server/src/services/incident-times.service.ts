import {
  type IReadMoment,
  type IReadWindow,
  type ITypedMoment,
  type IWindowFieldProblem,
  type IWindowMoment,
  pageWords,
  type TypedMomentReading,
  TypedWindowOutcome,
  type TypedWindowReading,
  type TypedWindowService,
  WindowField,
  type WindowReadBackService,
  YearlessDay,
} from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';
import { isSameTypedTime } from './incident-values.function.js';

/** The name of the form's field for each field the reader knows. */
const fieldNames: Record<WindowField, string> = {
  [WindowField.date]: 'startDate',
  [WindowField.time]: 'startTime',
  [WindowField.length]: 'endTime',
  [WindowField.endDate]: 'endDate',
  [WindowField.endTime]: 'endTime',
  [WindowField.zone]: 'startDate',
};

/** The reading of a form in which nobody typed a time. */
export const noTimes: IIncidentTimesReading = {
  errors: new Map(),
  question: null,
  readBack: '',
  isTimeAsked: false,
};

/**
 * Reads when an incident started and ended (F50, look guide §8.1). A day without a year is the latest such day, because an
 * incident is never still to come.
 */
export class IncidentTimesService {
  /**
   * @param reader - reads typed dates and times.
   * @param readBacks - writes back what was understood.
   */
  constructor(
    private readonly reader: TypedWindowService,
    private readonly readBacks: WindowReadBackService,
  ) {}

  /**
   * Reads the times of a sent form.
   *
   * @param sent - the form. A time the person left as it was is not read: a field has no seconds, so reading it would move
   *   the time.
   * @param timeZone - the page's zone, in which the times are typed.
   * @returns the times that were changed; or what is wrong with them; or what the person is asked first. Without the
   *   browser's help nobody has seen how a time was read, so a new reading is asked about once.
   */
  readTimes(sent: ISentIncidentForm, timeZone: string): IIncidentTimesReading {
    const isStartChanged = !isSameTypedTime(sent.values.start, sent.seen.start);
    const isEndChanged = isEndAsked(sent);
    if (!isStartChanged && !isEndChanged) {
      return noTimes;
    }
    const reading = this.readTyped(sent.values, timeZone);
    if (reading.outcome === TypedWindowOutcome.problem) {
      return { ...noTimes, errors: toErrors(reading.problems) };
    }
    if (reading.outcome === TypedWindowOutcome.question) {
      return { ...noTimes, question: reading };
    }
    const times = this.toTimes(reading, timeZone);
    if (!isStartChanged) {
      delete times.startedAt;
    }
    if (!isEndChanged) {
      delete times.endedAt;
    }
    return { ...times, isTimeAsked: times.errors.size === 0 && times.readBack !== sent.readBack };
  }

  /** Reads the start alone, or the start and the end of an incident that is over. */
  private readTyped(
    { isOver, start, end }: IIncidentValues,
    zoneId: string,
  ): TypedMomentReading | TypedWindowReading {
    const context = { zoneId, language: pageWords.language, yearlessDay: YearlessDay.latest };
    return isOver
      ? this.reader.read({ ...context, start: toTypedMoment(start), end: toTypedMoment(end) })
      : this.reader.readMoment(toTypedMoment(start), context);
  }

  /** @returns the moments of a reading and what was understood; or an error for each that is still to come. */
  private toTimes(reading: IReadMoment | IReadWindow, timeZone: string): IIncidentTimesReading {
    const { language } = pageWords;
    if (reading.outcome === TypedWindowOutcome.moment) {
      const readBack = this.readBacks.buildMomentReadBack(reading, timeZone, language);
      const startedAt = Date.parse(reading.at.moment);
      return { ...noTimes, errors: findTimesToCome(reading.at, null), readBack, startedAt };
    }
    const { start, end } = reading;
    return {
      ...noTimes,
      errors: findTimesToCome(start, end),
      readBack: this.readBacks.buildReadBack(reading, timeZone, language),
      startedAt: Date.parse(start.moment),
      endedAt: Date.parse(end.moment),
    };
  }
}

/** @returns whether the end is to be read: of an incident that is over, unless it is as it was. It is never left out. */
function isEndAsked({ values: { isOver, end }, seen }: ISentIncidentForm): boolean {
  const isEmpty = end.dateText === '' && end.timeText === '';
  return isOver && (isEmpty || !isSameTypedTime(end, seen.end));
}

/** @returns the fields as the reader takes them. Of a time that happens twice the first is meant; the read-back says which. */
function toTypedMoment({ dateText, timeText }: ITypedTime): ITypedMoment {
  return { dateText, timeText, isSecond: false };
}

/** @returns the words by the name of the form's field. */
function toErrors(problems: readonly IWindowFieldProblem[]): ReadonlyMap<string, string> {
  return new Map(problems.map(({ field, text }) => [fieldNames[field], text]));
}

/** @returns an error for each time that is still to come. */
function findTimesToCome(
  start: IWindowMoment,
  end: IWindowMoment | null,
): ReadonlyMap<string, string> {
  const { timeToCome } = incidentWords.errors;
  return new Map([
    ...(start.isPast ? [] : [['startTime', timeToCome] as const]),
    ...(end === null || end.isPast ? [] : [['endTime', timeToCome] as const]),
  ]);
}
