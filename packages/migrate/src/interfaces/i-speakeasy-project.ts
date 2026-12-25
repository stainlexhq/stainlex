import type { ISpeakeasyGenFile } from './i-speakeasy-gen-file.js';
import type { ISpeakeasyGenLock } from './i-speakeasy-gen-lock.js';
import type { ISpeakeasyWorkflow } from './i-speakeasy-workflow.js';

/**
 * The Speakeasy files of one project directory, read.
 */
export interface ISpeakeasyProject {
  /** `workflow.yaml`, or `null` for an older project that has only `gen.yaml`. */
  workflow: ISpeakeasyWorkflow | null;
  /** The root `.speakeasy/gen.yaml`, or `null` when there is none. */
  gen: ISpeakeasyGenFile | null;
  /** `.speakeasy/gen.lock`, or `null`. */
  lock: ISpeakeasyGenLock | null;
}
