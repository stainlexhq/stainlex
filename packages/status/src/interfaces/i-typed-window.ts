import type { ITypedLength } from './i-typed-length.js';
import type { ITypedMoment } from './i-typed-moment.js';

/** The fields of a form that ask for a window, before they are read (F50, look guide §8.1). */
export interface ITypedWindow {
  /** When it starts. */
  readonly start: ITypedMoment;
  /** When it ends: a length, or a date and a time of its own. */
  readonly end: ITypedLength | ITypedMoment;
  /** The IANA zone the person types in. */
  readonly zoneId: string;
  /** The admin's language, as a well-formed BCP 47 tag. Names are read in this language and in English. */
  readonly language: string;
}
