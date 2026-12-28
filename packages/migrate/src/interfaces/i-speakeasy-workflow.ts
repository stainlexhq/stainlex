import type { ISpeakeasyFileSource } from './i-speakeasy-file-source.js';
import type { ISpeakeasyWorkflowSource } from './i-speakeasy-workflow-source.js';
import type { ISpeakeasyWorkflowTarget } from './i-speakeasy-workflow-target.js';

/**
 * A read `.speakeasy/workflow.yaml`.
 */
export interface ISpeakeasyWorkflow {
  /** The file and its positions. */
  file: ISpeakeasyFileSource;
  /** The `speakeasyVersion` value (`latest`, `pinned` or a version), or `null`. */
  speakeasyVersion: string | null;
  /** The sources, in file order. */
  sources: readonly ISpeakeasyWorkflowSource[];
  /** The targets, in file order. */
  targets: readonly ISpeakeasyWorkflowTarget[];
}
