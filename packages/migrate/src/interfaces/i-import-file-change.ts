import type { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';

/**
 * One file an import plan writes, moves or removes (M19 design §4.1).
 */
export interface IImportFileChange {
  /** What happens to the file. */
  kind: ImportFileChangeKind;
  /** The file written, moved or removed, absolute. */
  path: string;
  /** Where a move puts the file, absolute; `null` for a write or a remove. */
  destination: string | null;
  /**
   * The text written: a write's whole file, or a move destination's new text (the move keeps the
   * history, then the file is rewritten); `null` for a remove, or a move that keeps the bytes.
   */
  text: string | null;
}
