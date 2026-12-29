import type { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { WindowField } from '../enums/window-field.enum.js';
import type { IPossibleDay } from './i-possible-day.js';

/** A date with two readings: the person chooses, and nothing is guessed (F50, look guide §8.1). */
export interface IWindowQuestion {
  /** Says which outcome this is. */
  readonly outcome: TypedWindowOutcome.question;
  /** The field that has two readings. */
  readonly field: WindowField.date | WindowField.endDate;
  /** The question, such as `Which day is 10/01/2027?`. It quotes what the person typed, so a screen must escape it. */
  readonly text: string;
  /** The words under the field itself. */
  readonly fieldText: string;
  /** Both days: the one with the day first, then the one with the month first. */
  readonly days: readonly [IPossibleDay, IPossibleDay];
}
