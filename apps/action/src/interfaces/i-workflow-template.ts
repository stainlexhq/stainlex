/**
 * The parts of a GitHub Actions workflow file the template specs read, parsed from its YAML. The key
 * names are GitHub's workflow syntax, UNCONFIRMED: not a pinned read.
 */
export interface IWorkflowTemplate {
  /** The events the workflow runs on, by event name. */
  readonly on: Readonly<Record<string, IWorkflowTrigger | null>>;
  /** The token's permissions, by scope. */
  readonly permissions: Readonly<Record<string, string>>;
  /** The group that serialises every run of the workflow, when it sets one at the top level. */
  readonly concurrency?: IWorkflowConcurrency;
  /** The jobs, by id. */
  readonly jobs: Readonly<Record<string, IWorkflowJob>>;
}

/** One event's filters. */
export interface IWorkflowTrigger {
  /** The branches a push or pull request must be on. */
  readonly branches?: readonly string[];
  /** The activity types of the event. */
  readonly types?: readonly string[];
}

/** The `concurrency` setting. */
export interface IWorkflowConcurrency {
  /** The group's name. */
  readonly group: string;
  /** Whether a new run cancels the one in progress. */
  readonly 'cancel-in-progress'?: boolean;
  /** How many runs may wait in the group; `max` keeps every one (UNCONFIRMED). */
  readonly queue?: string;
}

/** One job. */
export interface IWorkflowJob {
  /** The condition the job runs under. */
  readonly if?: string;
  /** The group that serialises the job's runs; a job its condition skips never joins it. */
  readonly concurrency?: IWorkflowConcurrency;
  /** The steps, in order. */
  readonly steps: readonly IWorkflowStep[];
}

/** One step. */
export interface IWorkflowStep {
  /** Whether the job goes on when the step fails. */
  readonly 'continue-on-error'?: boolean;
  /** The action the step runs. */
  readonly uses?: string;
  /** The shell commands the step runs, when it runs no action. */
  readonly run?: string;
  /** The action's inputs. */
  readonly with?: Readonly<Record<string, string | number>>;
}
