import type { IWorkspaceInitRequest } from '@stainlex/config';
import type { IMonitorCore } from '@stainlex/monitor';
import type { IPostmanModule } from '@stainlex/postman';
import type { SchemaObject } from 'ajv';

import type { IAdoptOutcome } from './i-adopt-outcome.js';
import type { IAdoptRecordedRequest } from './i-adopt-recorded-request.js';
import type { IAdoptRequest } from './i-adopt-request.js';
import type { IBuildOutcome } from './i-build-outcome.js';
import type { IBuildRequest } from './i-build-request.js';
import type { IConfigKeyClassification } from './i-config-key-classification.js';
import type { IConformanceReport } from './i-conformance-report.js';
import type { IConformanceRequest } from './i-conformance-request.js';
import type { IDocsServeListener } from './i-docs-serve-listener.js';
import type { IInitOutcome } from './i-init-outcome.js';
import type { IInitRequest } from './i-init-request.js';
import type { IDiffOutcome } from './i-diff-outcome.js';
import type { IDiffRequest } from './i-diff-request.js';
import type { IPreviewOutcome } from './i-preview-outcome.js';
import type { IPreviewRequest } from './i-preview-request.js';
import type { IMigrateOutcome } from './i-migrate-outcome.js';
import type { IMigrateRequest } from './i-migrate-request.js';
import type { IReleaseStatusOutcome } from './i-release-status-outcome.js';
import type { IRelativeWorkspace } from './i-relative-workspace.js';
import type { ISpecOutcome } from './i-spec-outcome.js';
import type { IStatusCore } from './i-status-core.js';
import type { IWorkspaceStatus } from './i-workspace-status.js';

/**
 * The pipeline, as every front end sees it (architecture v2, goal 1).
 */
export interface IStainlexCore {
  /** The generator's version: what `--version` prints and what generated file headers name. */
  readonly version: string;

  /** The bundled `stainless.yml` JSON schema, which `stainlex schema` prints (F2). */
  readonly configSchema: SchemaObject;

  /**
   * The API monitor (F48, design §3.3): `monitor run`, `daemon`, `init`, `import runscope`, `generate`, `explain`
   * and the check-file and run-report schemas `monitor schema` prints.
   */
  readonly monitor: IMonitorCore;

  /** The Postman collection generator (F49, design §2.4): `postman setup` so far. */
  readonly postman: IPostmanModule;

  /**
   * Loads the status page (F50, design part 1 §3): its rules, and the ways to its admin and its stores. The rules are
   * large and only the `status` commands need them, so they are imported by the first call.
   *
   * @returns the status page's part of the pipeline, the same one on every call.
   */
  loadStatus(): Promise<IStatusCore>;

  /**
   * Runs every stage and writes each enabled, shipped target to its output path.
   *
   * @param request - the run's inputs and threshold.
   * @returns the findings, the targets written and whether the run failed.
   */
  build(request: IBuildRequest): Promise<IBuildOutcome>;

  /**
   * Sets stainlex up: imports a detected project, or guesses a first config from a spec, then runs
   * the diagnostic pass over it (F9 `stainlex init`). A project already set up is left as it is.
   *
   * @param request - where to write, the spec, the `--org` value and the threshold.
   * @returns the findings of the guess and of the pass, what was written, and whether the run failed.
   * @throws DomainException for a refusal: no spec, more than one spec, or an import git could not
   *   undo.
   */
  init(request: IInitRequest): Promise<IInitOutcome>;

  /**
   * Runs the stages up to and including building the SDK model, and writes nothing.
   *
   * @param request - the run's inputs and threshold.
   * @returns the findings and whether the run failed.
   */
  lint(request: IBuildRequest): Promise<IBuildOutcome>;

  /**
   * Runs `lint`, applies the machine-applicable patches of its diagnostics to the config file
   * (never a spec file, F4 OM-4), and lints again (F42 `lint --fix`).
   *
   * @param request - the run's inputs and threshold.
   * @returns the findings and whether the run failed: the re-lint when the config changed, so a
   *   fixed finding is not reported and what remains is; otherwise the first run.
   */
  fixLint(request: IBuildRequest): Promise<IBuildOutcome>;

  /**
   * Runs the stages up to and including loading the spec, and returns the spec after
   * `openapi.transforms` (F5). Writes nothing.
   *
   * @param request - the run's inputs and threshold.
   * @returns the transformed document, the findings and whether the run failed.
   * @throws DomainException for a deliberate failure, such as a missing config or spec: the
   *   outcome has no `error` field, so the front end reports it as a thrown failure.
   */
  transformSpec(request: IBuildRequest): Promise<ISpecOutcome>;

  /**
   * Writes `.stainless/workspace.json` (F42 `workspace init`). Never overwrites.
   *
   * @param request - the directory, and the spec, config and output paths to name.
   * @returns the workspace the written file describes, every path relative to its root.
   * @throws DomainException for a refusal, such as `workspaceFileExists` or `outputPathOverlap`,
   *   its message's paths relative to the directory.
   */
  initWorkspace(request: IWorkspaceInitRequest): IRelativeWorkspace;

  /**
   * Discovers the workspace a run would use (F42 `workspace status`). Reads nothing else.
   *
   * @param request - where stainlex was run, and the `--config` and `--spec` overrides.
   * @returns the workspace and discovery's findings about it (ruling M66), every path relative to
   *   its root.
   * @throws DomainException when discovery fails, its message's paths relative to the start
   *   directory.
   */
  describeWorkspace(request: IBuildRequest): IWorkspaceStatus;

  /**
   * Runs `lint` now and after every settled change to the files it read, until `signal` aborts
   * (F42 `lint --watch`).
   *
   * @param request - the run's inputs and threshold.
   * @param onOutcome - receives each run's outcome, failing or not.
   * @param onFault - receives what a run threw when it was not a deliberate failure (an internal
   *   fault), and a watch that fails; watching goes on.
   * @param signal - ends the watch.
   * @returns once the watch has ended.
   * @throws Error when not even the first watch, before any run, can be opened.
   */
  watchLint(
    request: IBuildRequest,
    onOutcome: (outcome: IBuildOutcome) => void,
    onFault: (error: unknown) => void,
    signal: AbortSignal,
  ): Promise<void>;

  /**
   * `watchLint` where each run is `fixLint` (F42 `lint --watch --fix`): every run fixes the config
   * and reports the re-lint. A fix writes the config, which the watch sees as one more change; that
   * run fixes nothing, so it writes nothing and the watch settles.
   *
   * @param request - the run's inputs and threshold.
   * @param onOutcome - receives each run's outcome, failing or not.
   * @param onFault - receives what a run threw when it was not a deliberate failure, and a watch
   *   that fails; watching goes on.
   * @param signal - ends the watch.
   * @returns once the watch has ended.
   * @throws Error when not even the first watch, before any run, can be opened.
   */
  watchFixLint(
    request: IBuildRequest,
    onOutcome: (outcome: IBuildOutcome) => void,
    onFault: (error: unknown) => void,
    signal: AbortSignal,
  ): Promise<void>;

  /**
   * Runs the conformance scenarios against one target's driver, building each fixture they name
   * through the pipeline first (F20).
   *
   * @param request - the target, and the `--scenario` patterns or `null` for all.
   * @returns one result per scenario, in path order; on an unfiltered run, the contract rows with no
   *   passing scenario; and whether any result failed or any row is uncovered.
   * @throws ConformanceDriverMissingException when the target has no driver (exit `2`).
   * @throws ScenarioPatternUnmatchedException when a pattern matches no scenario (exit `2`).
   * @throws ConformanceFixtureBuildException when a fixture or its driver does not build (exit `1`).
   * @throws ConformanceStoppedException when stainlex is stopped while a fixture is prepared.
   * @throws ScenarioInvalidException when a scenario file breaks a rule.
   */
  runConformance(request: IConformanceRequest): Promise<IConformanceReport>;

  /**
   * Builds two revisions into scratch directories and compares their public surfaces and SDK models;
   * with `--breaking` it also raises `Breaking/*` diagnostics and runs the baseline compile check
   * (F41, F42 `diff`).
   *
   * @param request - the revisions, the flags and the run's inputs and threshold.
   * @returns the changes per target, the model diff, the findings, the acknowledged breaks and
   *   whether the run failed.
   * @throws DiffBuildFailedException when a side does not build into an SDK (exit `1`).
   * @throws DomainException for a deliberate failure, such as a missing spec or an unknown revision.
   */
  diff(request: IDiffRequest): Promise<IDiffOutcome>;

  /**
   * Previews the working tree against a base revision, offline: `diff --breaking` of the two, and the
   * diagnostics the change introduced and fixed (F40, F42 `preview`).
   *
   * @param request - the base (`null` for the merge base of `HEAD` and the release branch) and the
   *   run's inputs and threshold.
   * @returns the diff, the delta and whether the run failed: the diff did, or an introduced
   *   finding is at or above `--fail-on`.
   * @throws PreviewBaseNotFoundException when no base is named and `HEAD` shares no history with the
   *   release branch (exit `2`).
   * @throws DiffBuildFailedException when a side does not build into an SDK (exit `1`).
   * @throws DomainException for a deliberate failure, such as a missing spec or an unknown revision.
   */
  preview(request: IPreviewRequest): Promise<IPreviewOutcome>;

  /**
   * Runs `preview` now and after every settled change to the config and spec files, until `signal`
   * aborts (F42 `preview --watch`).
   *
   * @param request - the base and the run's inputs and threshold.
   * @param onOutcome - receives each run's outcome, failing or not.
   * @param onFault - receives what a run threw, such as a build that failed or a base that does not
   *   exist, and a watch that fails; watching goes on.
   * @param signal - ends the watch; a run in progress finishes and is reported first.
   * @returns once the watch has ended.
   * @throws Error when not even the first watch, before any run, can be opened.
   */
  watchPreview(
    request: IPreviewRequest,
    onOutcome: (outcome: IPreviewOutcome) => void,
    onFault: (error: unknown) => void,
    signal: AbortSignal,
  ): Promise<void>;

  /**
   * Writes the docs site, serves it with its own Astro dev server, and writes it again after every
   * settled change to the config and spec files, until `signal` aborts (F45 `stainlex docs`, M20 task
   * 1555).
   *
   * @param request - the run's inputs and threshold; its targets are replaced by the docs target.
   * @param listener - hears each build, each fault and what the server prints.
   * @param signal - ends the run.
   * @returns once the dev server, with every process it started, has ended.
   * @throws DomainException when the config has no docs target or no output path for it, when the
   *   site's packages are not installed, or when the dev server ends by itself.
   */
  serveDocs(
    request: IBuildRequest,
    listener: IDocsServeListener,
    signal: AbortSignal,
  ): Promise<void>;

  /**
   * Reads the config and the spec, classifies every key and extension, and reports how each is
   * handled, changing no file (F46 `stainlex migrate`).
   *
   * @param request - the run's inputs.
   * @returns the report, its Markdown and whether the run failed: any unsuppressed Error or Fatal.
   * @throws DomainException for a deliberate failure, such as a missing spec.
   */
  migrate(request: IMigrateRequest): Promise<IMigrateOutcome>;

  /**
   * Classifies one config key path without reading any file: the status `stainlex migrate` would give it, its owner
   * and phase, its diagnostic, and the key it is read as or was probably meant to be (M11 task 845).
   *
   * @param keyPath - the key, as a config writes it, for example `targets.typescript.package_name`.
   * @returns the key's classification.
   * @remarks
   * The same judgement as `migrate`'s report, from the same classification service, so `stainlex explain <key>` and
   * `stainlex migrate` cannot disagree about a key.
   */
  describeConfigKey(keyPath: string): IConfigKeyClassification;

  /**
   * Adopts a Stainless-generated repository in a scratch clone (F46 `stainlex adopt`, M7 design
   * �3.3): the layout, the preconditions, the input-pinning ladder and T1 (steps 0 to 3), the drift
   * (4), G1 and N1 with `--bot-identity` (5), the invariant (6), the release state (7), and with
   * `--push` G1 and N1 pushed and the adoption PR opened (9). The user's repository is never
   * written; only `--push` writes to its remote, never by force.
   *
   * @param request - the repository, the freeze time, the ladder's flags, the bot and `--push`.
   * @returns the run's step results, its report, its findings, whether it failed, and what the
   *   push did or the deliberate failure that stopped it.
   * @throws GitCommandFailedException when the path is not a readable git repository (exit `1`).
   * @throws AdoptionWorkspaceUnavailableException when the scratch clone exists or is unsafe (exit `2`).
   */
  adopt(request: IAdoptRequest): Promise<IAdoptOutcome>;

  /**
   * Resumes an adoption an earlier run recorded in its scratch clone (`adopt --resume`): verifies
   * the conflict review's merged result as N1, and with `--push` finishes a push the forge failed.
   *
   * @param request - the adopted repository, where stainlex was run and `--push`.
   * @returns the outcome, as `adopt` returns it.
   * @throws AdoptionRecordMissingException when there is no recorded adoption (exit `2`).
   */
  resumeAdoption(request: IAdoptRecordedRequest): Promise<IAdoptOutcome>;

  /**
   * Rolls back an adoption an earlier run recorded (`adopt --rollback`, M7 appendix �C): deletes
   * the scratch clone, and after a push reverts `generated` and closes or reverts the PR.
   *
   * @param request - the adopted repository and where stainlex was run.
   * @returns the outcome, with the rollback's commits and PRs.
   * @throws AdoptionRecordMissingException when there is no recorded adoption (exit `2`).
   */
  rollBackAdoption(request: IAdoptRecordedRequest): Promise<IAdoptOutcome>;

  /**
   * Reports the next version, the changelog preview and the maturity-ladder position of the local
   * repository, offline and writing nothing (F38, F42 `release status`).
   *
   * @param request - where stainlex was run, and the config and spec overrides the lint pass uses.
   * @returns the current and next versions, the preview, the maturity position, its findings and
   *   whether one is at or above `--fail-on`.
   * @throws DomainException for a deliberate failure: a missing config or spec, a missing or invalid
   *   release file (`releaseFileInvalid`), a tag the manifest names that is not in the repository, or
   *   an `origin` remote with no usable address (`releaseRepositoryUrl`).
   */
  releaseStatus(request: IBuildRequest): Promise<IReleaseStatusOutcome>;

  /**
   * Kills every child process the pipeline is running, with its whole process tree, and refuses to
   * start more. A run in progress then finishes promptly, its interrupted steps reported as failed.
   *
   * @returns once every child has exited. It never rejects.
   * @remarks
   * A front end calls it when it is interrupted (SIGINT, SIGTERM), and again on its way out as a
   * safety net, so no process stainlex started outlives it.
   */
  stop(): Promise<void>;

  /**
   * Kills, at once and synchronously, every process the pipeline started: each check command's
   * whole process tree and every mock server, including one still starting.
   *
   * @remarks
   * The emergency path for a repeated interrupt, when the front end is about to exit and cannot
   * wait for {@link stop}'s grace period. Nothing stainlex started may outlive it.
   */
  kill(): void;
}
