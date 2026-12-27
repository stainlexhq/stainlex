import type { ISpeakeasyWorkflowTarget } from './i-speakeasy-workflow-target.js';

/**
 * The one Speakeasy target an import is for.
 */
export interface ISpeakeasyTargetChoice {
  /** The workflow target, or `null` when the project has only `gen.yaml` and the language block chose it. */
  workflowTarget: ISpeakeasyWorkflowTarget | null;
  /** The target's name: the workflow key, or the language for a `gen.yaml`-only project. */
  name: string;
  /** The language, one of `speakeasyTargetNames`. */
  kind: string;
}
