import type { WindowField } from '../enums/window-field.enum.js';
import type { ITypedMoment } from './i-typed-moment.js';

/** A typed date and time, each read on its own, before they are joined to a moment (F50, look guide §8.1). */
export interface IReadMomentFields {
  /** What was typed. */
  readonly typed: ITypedMoment;
  /** Which field the date is. */
  readonly dateField: WindowField.date | WindowField.endDate;
  /** Which field the time is. */
  readonly timeField: WindowField.time | WindowField.endTime;
  /** Every day the date can mean, as `YYYY-MM-DD`: none, one or two. */
  readonly days: readonly string[];
  /** The time as `HH:mm`, or `null` when it cannot be read. */
  readonly time: string | null;
}
