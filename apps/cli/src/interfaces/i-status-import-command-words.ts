/** What a command says that imports a status page from one service (F50, task 1910). */
export interface IStatusImportCommandWords {
  summary: string;
  description: string;
  /** The help of `--old-subscribers`: whom it is about. */
  oldSubscribers: string;
  /** What it says when it begins. */
  start: string;
}
