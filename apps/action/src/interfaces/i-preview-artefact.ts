import type { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';

/**
 * One target's packaged preview: what was packed and where it is (F40, M6 task 587).
 */
export interface IPreviewArtefact {
  /** What the artefact is. */
  kind: PreviewArtefactKind;
  /** The packed files, or the Go module's directory, relative to the preview's output directory, POSIX, sorted. */
  files: readonly string[];
  /** The branch the Go module's commit is on (`codegen/preview/<ref>`), or `null` without one. */
  branch: string | null;
  /** The Go module's commit in the run's own clone, a full hash, or `null` without one. */
  commit: string | null;
}
