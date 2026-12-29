import type { YearlessDay } from '../enums/yearless-day.enum.js';

/** How typed dates and times are to be understood (F50, look guide §8.1). */
export interface ITypedWindowContext {
  /** The IANA zone the person types in. */
  readonly zoneId: string;
  /** The admin's language, as a well-formed BCP 47 tag. Names are read in this language and in English. */
  readonly language: string;
  /** Which day one without a year is; the next one when left out. */
  readonly yearlessDay?: YearlessDay;
}
