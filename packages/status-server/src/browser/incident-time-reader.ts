import {
  type IReadMoment,
  type IReadWindow,
  type ITypedMoment,
  pageWords,
  type TypedMomentReading,
  TypedWindowOutcome,
  type TypedWindowReading,
  type TypedWindowService,
  type WindowReadBackService,
  YearlessDay,
} from '@stainlex/status/preview';

import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';

/** @returns the fields as the reader takes them. Of a time that happens twice the first is meant; the read-back says which. */
function toTypedMoment({ dateText, timeText }: ITypedTime): ITypedMoment {
  return { dateText, timeText, isSecond: false };
}

/**
 * Reads the typed times of an incident, and writes back what was understood (F50, look guide §8.1). The browser and the
 * server read by this same code, so that the server need not ask about a reading that the person has seen.
 */
export class IncidentTimeReader {
  /**
   * @param windows - reads typed dates and times.
   * @param readBacks - writes back what was understood.
   */
  constructor(
    private readonly windows: TypedWindowService,
    private readonly readBacks: WindowReadBackService,
  ) {}

  /**
   * Reads the start alone, or the start and the end of an incident that is over. A day without a year is the latest such
   * day, because an incident is never still to come.
   *
   * @param typed - the fields.
   * @param zoneId - the zone in which they were typed.
   * @returns the moments, or what is wrong or asked.
   */
  read(
    { isOver, start, end }: Pick<IIncidentValues, 'start' | 'end' | 'isOver'>,
    zoneId: string,
  ): TypedMomentReading | TypedWindowReading {
    const context = { zoneId, language: pageWords.language, yearlessDay: YearlessDay.latest };
    return isOver
      ? this.windows.read({ ...context, start: toTypedMoment(start), end: toTypedMoment(end) })
      : this.windows.readMoment(toTypedMoment(start), context);
  }

  /**
   * Writes back what was understood.
   *
   * @param reading - the moments.
   * @param pageZoneId - the zone of the page.
   * @returns the text, such as `Tuesday 29 December 2026, 14:12. 14:12 UTC.`
   */
  describe(reading: IReadMoment | IReadWindow, pageZoneId: string): string {
    return reading.outcome === TypedWindowOutcome.moment
      ? this.readBacks.buildMomentReadBack(reading, pageZoneId, pageWords.language)
      : this.readBacks.buildReadBack(reading, pageZoneId, pageWords.language);
  }
}
