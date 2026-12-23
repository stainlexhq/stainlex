/** One entry of the e2e job's shard matrix in `.github/workflows/ci.yml`. */
export interface ICiShard {
  name: string;
  /** Space-separated filters; `vitest run --project e2e` selects a file whose path contains one. */
  files: string;
}

/** A shard with its `files` split into filters. */
export interface ICiShardFilters {
  name: string;
  filters: string[];
}

/**
 * The name-to-value map of a workflow's or a job's `permissions`, `with` or `env`.
 *
 * A type alias rather than an interface: ESLint's `consistent-indexed-object-style` refuses an index-signature
 * interface and `no-empty-object-type` an empty one extending `Record`. It follows `IDependencyGroup` and
 * `ISeedEnvironment` in this folder.
 */
export type IWorkflowValues = Readonly<Record<string, string>>;

/** One step of a workflow job, as the release workflow's spec reads it. */
export interface IWorkflowStep {
  /** The step's `id`, by which later steps read its outputs (`steps.<id>.outputs`). */
  id?: string;
  name?: string;
  /** The step's `if` condition as written, such as `${{ !inputs.dry-run }}`; absent when it always runs. */
  if?: string;
  /** The action the step runs: `owner/repository@ref`, or a local `./` path. */
  uses?: string;
  /** The shell script the step runs. */
  run?: string;
  with: IWorkflowValues;
  env: IWorkflowValues;
}

/** One job of a workflow, as the release workflow's spec reads it. */
export interface IWorkflowJob {
  id: string;
  /** The reusable workflow the job calls, when it calls one instead of running steps. */
  uses?: string;
  /** The job's `if` condition as written, such as `${{ !inputs.rehearse }}`; absent when it always runs. */
  if?: string;
  /** The jobs this one waits for (`needs`), always as a list. */
  needs: string[];
  /** The job's own `permissions`; `undefined` when the job declares none. */
  permissions?: IWorkflowValues;
  /** Whether the job passes anything through `secrets`. */
  passesSecrets: boolean;
  /** The deployment Environment the job runs in (`environment`), when it names one. */
  environment?: string;
  /** The job-level `env`, which every step of the job sees. */
  env: IWorkflowValues;
  steps: IWorkflowStep[];
}

/** A workflow's or a job's `concurrency`. */
export interface IWorkflowConcurrency {
  group: string;
  cancelInProgress: boolean;
}

/** The `branches` and `tags` filters of one `on:` trigger. */
export interface IWorkflowTriggerFilter {
  branches?: string[];
  tags?: string[];
  /** The activity types the trigger fires on, such as `closed`; absent for the default ones. */
  types?: string[];
}

/** One job of `ci.yml` as written, as the branch-model specs read it. */
export interface ICiWorkflowJob {
  name: string;
  /** The jobs this one waits for, as written: one name or a list. */
  needs?: string | string[];
  /** The job's `if` condition as written; absent when it always runs. */
  if?: string;
  steps?: IWorkflowStep[];
}

/** A workflow's `on` and `concurrency` and the names of its jobs, as the branch-model specs read them. */
export interface IWorkflowTriggers {
  on: {
    pull_request?: IWorkflowTriggerFilter;
    push?: IWorkflowTriggerFilter;
    workflow_dispatch?: null;
    workflow_call?: null;
  };
  concurrency: { group: string; 'cancel-in-progress': boolean };
  permissions?: IWorkflowValues;
  jobs: Record<string, ICiWorkflowJob>;
}
