import type { ISpeakeasyGenFile } from './i-speakeasy-gen-file.js';
import type { ISpeakeasyGenLock } from './i-speakeasy-gen-lock.js';

/**
 * The files of the chosen target's own directory: its `gen.yaml`, `gen.lock` and `.genignore`.
 */
export interface ISpeakeasyTargetFiles {
  /** The target's directory, absolute: the project directory, or the target's `output`. */
  directory: string;
  /** The target's directory relative to the project, POSIX; `.` for the project directory itself. */
  relativeDirectory: string;
  /** Its `gen.yaml`, falling back to the project's, or `null` when there is none. */
  gen: ISpeakeasyGenFile | null;
  /** Its `gen.lock`, falling back to the project's, or `null`. */
  lock: ISpeakeasyGenLock | null;
  /** The `.genignore` path, absolute, or `null` when there is none. */
  genignorePath: string | null;
}
