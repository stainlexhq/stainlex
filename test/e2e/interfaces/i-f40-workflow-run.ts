import type { IF40ActionRun } from './i-f40-action-run.js';

/** The event that starts a generated workflow, and the commit its checkout gets. */
export interface IF40WorkflowEvent {
  /** The event's file, which `GITHUB_EVENT_PATH` names. */
  readonly eventPath: string;
  /** The repository the workflow is in, as `owner/name`, and where it is on this machine. */
  readonly repository: readonly [name: string, path: string];
  /** The commit `actions/checkout` checks out of that repository. */
  readonly commit: string;
  /** The user's value for each example value of the file, as its header asks. */
  readonly values: Readonly<Record<string, string>>;
  /** The variables GitHub sets for this event, such as `GITHUB_BASE_REF`. */
  readonly variables: Readonly<Record<string, string>>;
}

/** What one run of a generated workflow did. */
export interface IF40WorkflowRun {
  /** The runs of the released action, in order. */
  readonly actions: readonly IF40ActionRun[];
  /** The actions of others the workflow used, without their version, such as `actions/checkout`. */
  readonly usedActions: readonly string[];
}
