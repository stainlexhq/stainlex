import type { IRunHistoryDay } from './i-run-history-day.js';

/**
 * One row of daily bars, in neutral terms (F50 task 1700): a name and the days it has results for. The dashboard maps
 * a check at a location onto it; another page maps whatever it draws.
 */
export interface IChartBar {
  /** The row's name, written in the row and in its text alternative, such as a location. */
  label: string;
  /** The days the row has results for, in any order; a day not listed is drawn as an empty bar. */
  days: ReadonlyArray<Pick<IRunHistoryDay, 'date' | 'runs' | 'failures' | 'missedRuns'>>;
}
