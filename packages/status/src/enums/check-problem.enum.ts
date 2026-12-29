/** Why a check says nothing about its component (F50, design part 2 §6.2 and §6.3). */
export enum CheckProblem {
  /** Every feed that has it is quiet, so it is the monitor that says nothing. */
  feedQuiet = 'feedQuiet',
  /** No feed has it: its file was renamed or removed. */
  missing = 'missing',
  /** It cannot run, such as when a variable is not set. */
  skipped = 'skipped',
  /** The monitor works, but this check has not come to an end for a long time. */
  overdue = 'overdue',
}
