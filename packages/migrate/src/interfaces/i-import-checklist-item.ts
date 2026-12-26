/**
 * One step outside the repository the user takes by hand after an import (M19 design §4.1, §3.3):
 * a secret to delete, a workflow line to change, an app to uninstall.
 */
export interface IImportChecklistItem {
  /** Where the step applies: a file and line (`.github/workflows/sync.yml:13`) or a named setting. */
  location: string;
  /** What to do there, as one sentence. */
  action: string;
}
