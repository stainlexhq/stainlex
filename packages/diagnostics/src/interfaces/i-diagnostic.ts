import type { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import type { IDiagnosticLocation } from './i-diagnostic-location.js';
import type { IFixPatch } from './i-fix-patch.js';

/**
 * A coded finding about the spec, the config or the build. Diagnostics are data: a stage adds
 * them to the collector and the run continues, unless one is fatal.
 */
export interface IDiagnostic {
  /** Stable `Category/Name` code, or a Stainless Misc code with no prefix. Never renamed once published. */
  code: string;
  /** How serious the finding is. Must be one the code's catalogue entry allows. */
  severity: DiagnosticSeverity;
  /** One sentence, in the user's terms. */
  message: string;
  /** Where the finding points. */
  location: IDiagnosticLocation;
  /** The output kind (for example `typescript`) when the finding applies to one target only. */
  target: string | null;
  /** A suggested edit, when there is one. */
  fix: string | null;
  /**
   * The `fix` as config edits a tool can apply, when the edit is mechanical; absent otherwise, and
   * then left out of the JSON too. Set only on a diagnostic with a config location: its operations
   * edit that file.
   */
  patch?: IFixPatch;
  /**
   * What a maintainer needs and a user does not, kept out of `message` (design v1 §5.2, H-9): the
   * owner, the phase, the internal reason and the evidence refs, for example
   * `Owner: F22 (M5). Reason: method pets.retrieve: parameter petId: positional.`. Absent when there
   * is none, and then left out of the JSON too; printed under the message only with `--debug`, and
   * always written by `--format json`.
   */
  detail?: string;
}
