import type { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';

/**
 * One file an import writes, moves or removes, as `init` and `migrate` print it (M19 design §3.1
 * step 4, §3.2 **Files**).
 */
export interface IImportFileSummary {
  /** What happens to the file. */
  kind: ImportFileChangeKind;
  /** The file, relative to the start directory and POSIX. */
  path: string;
  /** Where a move puts the file, relative and POSIX; `null` for a write or a remove. */
  destination: string | null;
}
