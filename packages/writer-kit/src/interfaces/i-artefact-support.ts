import type { ArtefactKind } from '../enums/artefact-kind.enum.js';

/**
 * Which artefacts a target's language profile provides, and who writes the rest. Unconfirmed name.
 */
export interface IArtefactSupport {
  /** The artefacts written for the target, each in its own language. */
  writtenArtefacts: readonly ArtefactKind[];
  /**
   * The artefacts the target has no use for, such as the CLI's `api.md`: not written, and not reported as
   * missing. Absent for none.
   */
  inapplicableArtefacts?: readonly ArtefactKind[];
  /**
   * The feature and milestone that write the others, such as `F22 (M5)`, named in the
   * `Unsupported/BehaviourNotWritten` Warning raised for each one skipped (ruling ON-25).
   */
  owner: string;
}
