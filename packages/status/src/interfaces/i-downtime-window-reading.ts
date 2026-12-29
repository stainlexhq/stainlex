import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { IRepeatedTimeWords, ISkippedTimeWords } from '../interfaces/i-clock-change-words.js';
import type { IWindowQuestion } from '../interfaces/i-window-question.js';

/** What the typed window of a downtime says (F50, look guide §8.1). */
export interface IDowntimeWindowReading {
  /** The window; `null` when it cannot be read. */
  window: IReadWindow | null;
  /** What was understood, in the person's time, in UTC and in the page's; empty when it cannot be read. */
  readBack: string;
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
  /** The question about a date with two readings; `null` when there is none. */
  question: IWindowQuestion | null;
  /** That the start does not exist and was moved; `null` when it does. */
  skipped: ISkippedTimeWords | null;
  /** Which one is meant of a start that happens twice; `null` when it happens once. */
  repeated: IRepeatedTimeWords | null;
}
