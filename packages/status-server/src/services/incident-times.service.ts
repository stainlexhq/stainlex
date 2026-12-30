import {
  type IReadMoment,
  type IReadWindow,
  type IWindowFieldProblem,
  type IWindowMoment,
  TypedWindowOutcome,
  WindowField,
} from '@stainlex/status';

import type { IncidentTimeReader } from '../browser/incident-time-reader.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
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
  /** @param reader - reads the typed fields, as the admin's script does. */
  constructor(private readonly reader: IncidentTimeReader) {}

  /**
   * Reads the times of a sent form.
   *
   * @param sent - the form. A time the person left as it was is not read: a field has no seconds, so reading it would move
   *   the time.
   * @param view - the person's zone, in which the times are typed, and the page's.
   * @returns the times that were changed; or what is wrong with them; or what the person is asked first. Without the
   *   browser's help nobody has seen how a time was read, so a new reading is asked about once.
   */
  readTimes(
    sent: ISentIncidentForm,
    { page, zone }: Pick<IIncidentScreenView, 'page' | 'zone'>,
  ): IIncidentTimesReading {
    const isStartChanged = !isSameTypedTime(sent.values.start, sent.seen.start);
    const isEndChanged = isEndAsked(sent);
    if (!isStartChanged && !isEndChanged) {
      return noTimes;
    }
    const reading = this.reader.read(sent.values, zone.zoneId);
    if (reading.outcome === TypedWindowOutcome.problem) {
      return { ...noTimes, errors: toErrors(reading.problems) };
    }
    if (reading.outcome === TypedWindowOutcome.question) {
      return { ...noTimes, question: reading };
    }
    const times = this.toTimes(reading, page.timeZone);
    if (!isStartChanged) {
      delete times.startedAt;
    }
    if (!isEndChanged) {
      delete times.endedAt;
    }
    return { ...times, isTimeAsked: times.errors.size === 0 && times.readBack !== sent.readBack };
  }

  /**
   * Finds out when an incident began that is shown before anything is saved.
   *
   * @param values - the fields.
   * @param view - the person's zone.
   * @returns the start, in milliseconds since 1970; `null` when none is typed that can be read.
   */
  readStart(values: IIncidentValues, { zone }: IIncidentScreenView): number | null {
    const reading = this.reader.read({ ...values, isOver: false }, zone.zoneId);
    return reading.outcome === TypedWindowOutcome.moment ? Date.parse(reading.at.moment) : null;
  }

  /** @returns the moments of a reading and what was understood; or an error for each that is still to come. */
  private toTimes(reading: IReadMoment | IReadWindow, pageZoneId: string): IIncidentTimesReading {
    const readBack = this.reader.describe(reading, pageZoneId);
    if (reading.outcome === TypedWindowOutcome.moment) {
      const startedAt = Date.parse(reading.at.moment);
      return { ...noTimes, errors: findTimesToCome(reading.at, null), readBack, startedAt };
    }
    const { start, end } = reading;
    return {
      ...noTimes,
      errors: findTimesToCome(start, end),
      readBack,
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
