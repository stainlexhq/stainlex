import type { FailOnThreshold } from '@stainlex/diagnostics';
import type { IReviewRequestHost } from '@stainlex/repo';

import type { ICommitMessageSource } from './i-commit-message-source.js';
import type { IPlannedProject } from './i-planned-project.js';

/**
 * What a front end asks the pipeline to build or lint.
 */
export interface IBuildRequest {
  /** Where stainlex was run; the search for the workspace file and the config starts here. */
  startDirectory: string;
  /** The `--config` path, relative to `startDirectory`, or `null` to discover it. */
  configOverride: string | null;
  /** The `--spec` paths, relative to `startDirectory`. Empty to discover the spec. */
  specOverrides: readonly string[];
  /** Whether `--verbose` is on, which turns each discovery step that matched into a Note. */
  isVerbose: boolean;
  /**
   * Whether this builds a past revision rather than the working tree, so discovery reads the
   * Stainless names of a pre-migration revision (M19 design §2.2). Set by the diff's side build.
   */
  isHistoricalRevision?: boolean;
  /** Whether remote `$ref`s may be fetched. Read by the spec loader. */
  allowRemoteRefs: boolean;
  /** The lowest severity that fails the run (`--fail-on`). */
  failOn: FailOnThreshold;
  /**
   * Whether `build --skip-tests` is on: each target's test step is skipped, so no Jest or mock
   * server starts, while its lint (type-check) step still runs and still fails the build. Read by
   * the write-targets stage only; `lint` and every other command pass `false`.
   */
  isTestStepSkipped: boolean;
  /**
   * Whether a target that is part of the user's own project is not checked, as `stainlex docs` asks: see
   * `ITargetBuildInputs.isProjectCheckSkipped`. Absent is `false`.
   */
  isProjectCheckSkipped?: boolean;
  /**
   * Whether the package a target writes beside its SDK, such as the MCP server, is written and not checked
   * (`CheckWorkspaceService`, M9 task 765): conformance compiles it itself. Absent is `false`.
   */
  isWorkspaceCheckSkipped?: boolean;
  /**
   * Whether `build --offline` is on: each target's check environment (Python's uv venv and pinned
   * pyright) is taken only from the user cache, nothing is installed, and a cold one fails the target
   * with `Toolchain/EnvironmentUnavailable` (M18 task 1350, design 3 §9.2). Read by `build` only;
   * `lint` and every other command leave it absent, which installs online on first use.
   */
  isOffline?: boolean;
  /**
   * Whether `build --skip-unsupported` (or `preview --skip-unsupported`) is on: each method, model or
   * pagination scheme a target cannot write yet is left out of that target's SDK with one
   * `Unsupported/Skipped` Warning, instead of blocking the target (design v1 §4, H-5 (d), H-6 (a);
   * task 1313). Absent is off, as for `lint` and every other command.
   */
  isSkippingUnsupported?: boolean;
  /**
   * A planned project to read in place of discovering one and loading its config, so `migrate` can
   * lint an import before it is written (M19 design §3.2). Absent, the files on disk are read. Set
   * only for `lint`-stage runs, which write nothing.
   */
  plannedProject?: IPlannedProject;
  /**
   * A directory every enabled target is written under, as `<scratchOutputRoot>/<target>`, instead of
   * its workspace output path; absent for a run that writes where the workspace says. Set only by
   * `diff`, whose builds must never touch an output path (F41; stainlex-own, UNCONFIRMED).
   */
  scratchOutputRoot?: string;
  /**
   * `build --target <t>...` (D110): the only enabled targets the build writes, or, with
   * `isIntegrating`, integrates; absent for every enabled target. A name the config does not list,
   * lists with `skip: true`, or that stainlex has no writer for, is refused with
   * `targetSelectionInvalid` before anything is built. The SDK model is still built for every
   * enabled target, so a selected target's output is what a build of every target writes for it.
   * Read by `build` only; `lint` and every other command leave it absent.
   */
  selectedTargets?: readonly string[];
  /**
   * Whether `build --integrate` is on: each target is built in a scratch directory and committed
   * onto its clone's `generated` branch, instead of replacing its output path (F37). Read by the
   * write-targets stage only; `lint` and every other command pass `false`.
   */
  isIntegrating: boolean;
  /**
   * Whether `build --integrate --push` is on: `generated` is pushed to `origin` after each commit,
   * fast-forward only. Meaningful only with `isIntegrating`.
   */
  isPushing: boolean;
  /**
   * Whether `build --integrate --resume` is on: integration resumes from a merged conflict review,
   * and one still open fails the run instead of pausing it (F37). Meaningful only with
   * `isIntegrating`.
   */
  isResuming: boolean;
  /**
   * The forge that holds the conflict review's pull or merge request, for a caller running inside
   * one (the action's `build` mode, M6b task 586-F). Absent, the review stays on the local host:
   * its two branches and the route to them, as the CLI does. Meaningful only with `isIntegrating`.
   */
  reviewHost?: IReviewRequestHost;
  /**
   * Under `--integrate`, what supplies the subject and body each target's generated commit carries
   * in place of the fixed `chore: update generated SDK`: the commit messages the action's `merge`
   * mode read from the preview comment (F40, M6 task 590), else the message computed from the
   * SDK-model diff (F38, task 574), which the action's `build` mode always supplies. It is asked
   * once, for the targets that were built. A target it does not name, and every target when it is
   * absent (the CLI), gets the fixed text. The `Stainlex-*` trailers are always the pipeline's own,
   * never taken from it.
   */
  commitMessageSource?: ICommitMessageSource;
  /**
   * Under `--integrate`, the config branch `<B>` to build (`build --config-branch`, 569-W): each
   * target commits onto `codegen/<B>` and integrates onto `integrated/<B>` (F37 branch table),
   * vetted as the integrated branch is, and `generated` and the integrated branch do not move. Such
   * a run neither pushes nor resumes: with `isPushing` or `isResuming` it is refused with
   * `configBranchRefused` before anything is built. Absent, the build integrates onto the
   * integrated branch.
   */
  configBranch?: string;
  /**
   * With `configBranch`, whether `codegen/<B>`, `integrated/<B>` and `<B>` are pushed to `origin` once
   * integrated, so a run on another runner can merge `<B>` (F37, F40): the action's
   * `push_config_branch` input. Refused with `configBranchRefused` before anything is built when
   * `<B>` could be somebody else's branch (`ConfigBranchPublicationService`). Absent is `false`: a
   * config branch build pushes nothing (D123). No CLI flag sets it.
   */
  isPushingConfigBranch?: boolean;
  /**
   * Under `--integrate`, a config branch `<B>` to merge into each target's integrated branch once
   * the build has been integrated onto it: the action's `merge` mode passes its `merge_branch` input
   * (F37 and F40, the config branch's merge into its parent). `<B>`'s own custom code is copied with
   * `ConfigBranchService.mergeIntoParent`, vetted with the target's type check before the
   * integrated branch moves, and pushed with it under `isPushing`. A copy that conflicts or fails
   * the check stops the run with `configBranchConflict` and opens no review (ON-61). Not read with
   * `configBranch`, whose run does not touch the integrated branch. No CLI flag sets it.
   */
  mergedConfigBranch?: string;
}
