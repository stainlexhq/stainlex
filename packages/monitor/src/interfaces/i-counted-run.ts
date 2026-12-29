/**
 * A run a daily file has counted (F50, appendix 2 §G), so that the run finds what it counted there itself.
 */
export interface ICountedRun {
  /** The run's id. */
  runId: string;
  /** Which of the run's writes the file holds, from 1: a later one replaces what this one counted. */
  write: number;
}
