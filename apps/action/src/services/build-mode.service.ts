import { readFile } from 'node:fs/promises';

import { ConfigFileNotFoundException } from '@stainlex/config';
import { DiffBuildFailedException, type IBuildRequest } from '@stainlex/core';
import {
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import {
  configHashTrailerKey,
  GithubGitHost,
  GitlabReviewRequestHost,
  generatorTrailerKey,
  type IReviewRequestHost,
  RevisionNotFoundException,
  specHashTrailerKey,
} from '@stainlex/repo';

import {
  buildModeInputs,
  checkoutRevision,
  commitMessageNotComputedFix,
  eventPathVariable,
  gitlabBuildModeInputs,
  gitlabBuildUnusedInputReasons,
  mainProjectBranch,
  pushConfigBranchUnusedReason,
} from '../constants/build-mode.constant.js';
import {
  gitlabCommitMessageVariable,
  gitlabProjectPathVariable,
} from '../constants/gitlab-ci.constant.js';
import { firstParentSuffix } from '../constants/merge-mode.constant.js';
import { repositoryVariable } from '../constants/sync-mode.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { BuildBaseMissingException } from '../exceptions/build-base-missing.exception.js';
import { BuildSettingMissingException } from '../exceptions/build-setting-missing.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import type { IActionModeRunner } from '../interfaces/i-action-mode-runner.js';
import type { IBuildModeParts } from '../interfaces/i-build-mode-parts.js';
import type { IComputedCommitMessageBasis } from '../interfaces/i-computed-commit-message-basis.js';
import type { IPushEvent } from '../interfaces/i-push-event.js';

/** The three trailers that mark a commit as stainlex's own output (M6 decision 4). */
const generatedCommitTrailerKeys = [generatorTrailerKey, specHashTrailerKey, configHashTrailerKey];

/**
 * The action's `build` mode (F40; M6 design §3.2.9): on a push, runs `stainlex build --integrate
 * --push`, so the build is committed onto `generated`, integrated and pushed. A conflict opens its
 * review request on the forge the job runs in: GitHub, or GitLab under GitLab CI (task 586-F).
 *
 * A `branch` input other than `main` (the upstream build's own default, "Stainless branch to create
 * the build on") runs `stainlex build --integrate --config-branch <branch>` instead: the build lands
 * on `codegen/<B>` → `integrated/<B>` → `<B>` (F37, F40) and, as the CLI flag does, pushes nothing,
 * because a config branch build neither pushes nor resumes (569-W, D123). `push_config_branch: true`
 * asks for the push of that config branch's own branches, so a `merge` on another runner finds them.
 * Reading `branch` as the config branch is stainlex's own, UNCONFIRMED.
 *
 * @remarks
 * Each generated commit carries the message computed from the SDK-model diff between the checkout's
 * first parent and the checkout (F38; task 574), as `merge` computes it for a target with no edited
 * block, so an added method releases a minor and not the patch the fixed `chore: update generated
 * SDK` would. There is no preview comment to edit here: F40's editable messages reach `generated`
 * and `next` through `merge`. The checkout must hold the first parent (`fetch-depth: 2`); the
 * repository's first commit, which has none, keeps the fixed text and raises a Note.
 */
export class BuildModeService implements IActionModeRunner {
  /**
   * @param parts - the pipeline, the input and computed-message services, git and the checkout.
   */
  constructor(private readonly parts: IBuildModeParts) {}

  /**
   * Builds, unless the push is the generator's own commit.
   *
   * @param inputs - the action's inputs; `config_path`, `oas_path`, `fail_on`, `guess_config` and
   *   `multiple_commit_messages` are used.
   * @param environment - the process environment, which names the event file.
   * @returns the build's diagnostics, with one `Action/InputNotUsed` Note per set input the build
   *   does not use, the `Action/GuessConfigWithoutAssist` Note when `guess_config` is set, the
   *   `Action/CommitMessageNotComputed` Note on a first commit, and the build's own failure when it
   *   stopped on one. A run the loop guard skipped has none of them. A run whose `init` fallback
   *   wrote no config (an invalid spec) returns `init`'s diagnostics and builds nothing.
   * @remarks
   * `guess_config` with no config runs `stainlex init` in the checkout first, so the build uses the
   * drafted config (F40 entry 1, F9); where a config exists, or `config_path` names one, `init` does
   * not run and the existing config is built.
   * The loop guard: a push whose head commit message carries the `Stainlex-Generator`,
   * `Stainlex-Spec-Hash` and `Stainlex-Config-Hash` trailers is skipped, because the action's own
   * push of `generated` would otherwise start the action again. All three are needed, so a person's
   * commit that quotes one trailer still builds. A run with no event file, such as a manual
   * dispatch, always builds. Requiring all three is a stainlex choice, UNCONFIRMED against
   * Stainless's own guard.
   */
  async run(inputs: IActionInputs, environment: NodeJS.ProcessEnv): Promise<IActionModeOutcome> {
    const headCommitMessage = await this.readHeadCommitMessage(environment);
    if (headCommitMessage !== null && this.isGeneratedCommitMessage(headCommitMessage)) {
      return { diagnostics: [], error: null };
    }
    const reviewHost = this.resolveReviewHost(inputs, environment);
    const request = this.createRequest(inputs);
    const isPerTarget = inputs.multipleCommitMessages ?? true;
    const base = `${checkoutRevision}${firstParentSuffix}`;
    const notes: IDiagnostic[] = [];
    if (!(await this.draftConfigIfRequested(inputs, request, notes))) {
      return {
        diagnostics: [...this.toUnusedInputNotes(inputs, environment), ...notes],
        error: null,
      };
    }
    const outcome = await this.parts.stainlexCore.build({
      ...request,
      ...(reviewHost === undefined ? {} : { reviewHost }),
      commitMessageSource: {
        resolveMessages: (targets) =>
          this.computeMessages({ request, targets, base, isPerTarget }, notes),
      },
    });
    return {
      diagnostics: [
        ...this.toUnusedInputNotes(inputs, environment),
        ...notes,
        ...outcome.diagnostics,
      ],
      error: outcome.error,
    };
  }

  /**
   * Runs `stainlex init` when `guess_config` is set and the checkout has no config.
   *
   * @param inputs - the action's inputs.
   * @param request - the build request, whose start directory and spec `init` shares.
   * @param notes - where the `Action/GuessConfigWithoutAssist` Note, or `init`'s diagnostics when it
   *   wrote nothing, go.
   * @returns `false` when `init` wrote no config, so there is nothing to build; else `true`.
   */
  private async draftConfigIfRequested(
    inputs: IActionInputs,
    request: IBuildRequest,
    notes: IDiagnostic[],
  ): Promise<boolean> {
    if (!inputs.guessConfig) {
      return true;
    }
    if (this.isConfigPresent(request)) {
      notes.push(this.parts.actionInputService.toGuessConfigNote(null));
      return true;
    }
    const initOutcome = await this.parts.stainlexCore.init({
      ...request,
      org: null,
      isIntegrating: false,
      isPushing: false,
      from: null,
      apiName: null,
      isDirtyAllowed: false,
    });
    if (initOutcome.existingConfigPath !== null) {
      notes.push(this.parts.actionInputService.toGuessConfigNote(null));
      return true;
    }
    if (initOutcome.configPath === null) {
      notes.push(...initOutcome.diagnostics);
      return false;
    }
    notes.push(this.parts.actionInputService.toGuessConfigNote(initOutcome.configPath));
    return true;
  }

  /**
   * Whether the build would find a config: `config_path` names one, or discovery finds one.
   *
   * @remarks A directory holding several configs, or only Stainless files, counts as present: the
   *   build then refuses it with `Migration/AmbiguousConfigFile` or `Migration/NotMigrated`, which
   *   `init` must not hide by writing another config.
   */
  private isConfigPresent(request: IBuildRequest): boolean {
    if (request.configOverride !== null) {
      return true;
    }
    try {
      this.parts.workspaceDiscoveryService.discover(
        request,
        this.parts.diagnosticsModule.createCollector(),
      );
      return true;
    } catch (error) {
      if (error instanceof ConfigFileNotFoundException) {
        return false;
      }
      if (error instanceof PipelineStoppedException) {
        return true;
      }
      throw error;
    }
  }

  /**
   * Computes the message of each target the build is about to commit, from the SDK-model diff
   * between the checkout's first parent and the checkout. The pipeline asks once the targets are
   * built, so a run that builds nothing never diffs.
   *
   * @param basis - the request, the built targets, the first parent and whether a message is the
   *   target's own.
   * @param notes - where the `Action/CommitMessageNotComputed` Note or Warning goes.
   * @returns the message of every built target, by target; none, so each takes the pipeline's
   *   fixed text, on a first commit or when a side of the diff does not build.
   * @throws BuildBaseMissingException when a shallow checkout lacks the first parent, in place of
   *   the pipeline's own revision error, so the fix is named.
   * @remarks When a side of the diff does not build (`DiffBuildFailedException`; a target either
   *   side refuses fails the whole diff), each target keeps the fixed text and the commit still
   *   lands: an unattended push that could not be recovered without a spec change is worse than an
   *   understated release, which the release PR's break detection (F41) and its title (F38
   *   acceptance 2) guard. The parent side failing, as on a push that fixes a broken config, raises
   *   a located Warning; the checkout side failing raises the Note, since the build itself fails
   *   then. `merge`, with a person in the loop, still fails (F40). Stainlex choices, UNCONFIRMED.
   */
  private async computeMessages(
    basis: IComputedCommitMessageBasis,
    notes: IDiagnostic[],
  ): Promise<ReadonlyMap<string, string>> {
    try {
      return await this.parts.commitMessageFromDiffService.writeMessages(basis);
    } catch (error) {
      if (error instanceof RevisionNotFoundException && error.revision === basis.base) {
        return this.resolveMissingBase(basis.base, notes);
      }
      if (error instanceof DiffBuildFailedException) {
        notes.push(
          error.side === 'base'
            ? this.toBaseNotBuiltWarning(error)
            : this.toMessageNotComputedNote(error.message),
        );
        return new Map();
      }
      throw error;
    }
  }

  /**
   * Tells a first commit, which has no parent and so nothing to diff from, from a shallow checkout
   * that did not fetch the parent.
   *
   * @param base - the first parent as the diff named it.
   * @param notes - where the first commit's Note goes.
   * @returns no messages, so each target takes the pipeline's fixed text, with the Note raised.
   * @throws BuildBaseMissingException when the checkout is shallow.
   * @remarks Building the first commit with the fixed text is a stainlex choice, UNCONFIRMED: no
   *   base exists for a diff, and the SDK's first release takes its first version whatever the
   *   commit type (F38).
   */
  private async resolveMissingBase(
    base: string,
    notes: IDiagnostic[],
  ): Promise<ReadonlyMap<string, string>> {
    const repositoryPath = await this.parts.gitRepositoryService.resolveTopLevel(
      this.parts.startDirectory,
    );
    if (await this.parts.gitHistoryService.isShallow(repositoryPath)) {
      throw new BuildBaseMissingException(base);
    }
    notes.push(
      this.toMessageNotComputedNote(
        "The checkout is the repository's first commit, so there is no parent to diff from.",
      ),
    );
    return new Map();
  }

  /**
   * The Warning that the parent side of the diff did not build, so each generated commit carries
   * the fixed message and the release type may be understated.
   *
   * @param error - the diff's failure, with the parent build's Error and Fatal diagnostics.
   * @returns the `Action/CommitMessageNotComputed` Warning, at the first failure's place in the
   *   parent revision and for its target.
   */
  private toBaseNotBuiltWarning(error: DiffBuildFailedException): IDiagnostic {
    const [firstFailure] = error.failures;
    return {
      ...this.toMessageNotComputedNote(
        `${error.message} The position is in ${String(error.revision)}.`,
      ),
      severity: DiagnosticSeverity.warning,
      location: firstFailure?.location ?? { spec: null, config: null, surface: null },
      target: firstFailure?.target ?? null,
      fix: commitMessageNotComputedFix,
    };
  }

  /**
   * The Note that each generated commit carries the pipeline's fixed message.
   *
   * @param reason - why the message could not be computed.
   * @returns the `Action/CommitMessageNotComputed` Note.
   */
  private toMessageNotComputedNote(reason: string): IDiagnostic {
    return {
      code: 'Action/CommitMessageNotComputed',
      severity: DiagnosticSeverity.note,
      message: `${reason} Each generated commit carries the fixed message instead of the one computed from the SDK model diff.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }

  /**
   * The request the build and its diff share: `build --integrate --push` from the checkout.
   *
   * @param inputs - the action's inputs; `config_path`, `oas_path`, `fail_on` and `branch` are
   *   read, and `push_config_branch` on a config branch.
   * @returns the request, with no review host and no commit messages yet: on a config branch,
   *   `build --integrate --config-branch <branch>`, which pushes that branch only when asked.
   */
  private createRequest(inputs: IActionInputs): IBuildRequest {
    const configBranch = this.findConfigBranch(inputs);
    return {
      startDirectory: this.parts.startDirectory,
      configOverride: inputs.values.get('config_path') ?? null,
      specOverrides: this.resolveSpecOverrides(inputs),
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: inputs.failOn,
      isTestStepSkipped: false,
      isIntegrating: true,
      isPushing: configBranch === null,
      isResuming: false,
      ...(configBranch === null
        ? {}
        : { configBranch, isPushingConfigBranch: inputs.pushConfigBranch }),
    };
  }

  /** The config branch the `branch` input names, or `null` on `mainProjectBranch`. */
  private findConfigBranch(inputs: IActionInputs): string | null {
    const branch = inputs.values.get('branch') ?? mainProjectBranch;
    return branch === mainProjectBranch ? null : branch;
  }

  /**
   * Picks the forge the conflict review opens its request on: GitLab under GitLab CI, else GitHub
   * where the workflow names its repository, else none, which leaves the review on local branches.
   *
   * @returns the forge's host, or `undefined` when no forge is configured.
   * @throws BuildSettingMissingException under GitLab CI when `CI_PROJECT_PATH` is unset.
   */
  private resolveReviewHost(
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
  ): IReviewRequestHost | undefined {
    if (this.parts.actionInputService.isGitlabCi(environment)) {
      const projectPath = environment[gitlabProjectPathVariable] ?? '';
      if (projectPath === '') {
        throw new BuildSettingMissingException(gitlabProjectPathVariable);
      }
      return new GitlabReviewRequestHost(
        this.parts.actionInputService.toGitlabHostSettings(projectPath, environment),
      );
    }
    const repository = environment[repositoryVariable] ?? '';
    return repository === ''
      ? undefined
      : new GithubGitHost(
          this.parts.actionInputService.toGithubHostSettings(repository, inputs, environment),
        );
  }

  private toUnusedInputNotes(inputs: IActionInputs, environment: NodeJS.ProcessEnv): IDiagnostic[] {
    const isGitlab = this.parts.actionInputService.isGitlabCi(environment);
    return this.parts.actionInputService.toUnusedInputNotes(
      inputs,
      ActionMode.build,
      [
        ...(isGitlab ? gitlabBuildModeInputs : buildModeInputs),
        ...(this.findConfigBranch(inputs) === null ? [] : ['push_config_branch']),
      ],
      new Map([
        ...(isGitlab ? gitlabBuildUnusedInputReasons : []),
        ['push_config_branch', pushConfigBranchUnusedReason],
      ]),
    );
  }

  private resolveSpecOverrides(inputs: IActionInputs): readonly string[] {
    const specPath = inputs.values.get('oas_path');
    return specPath === undefined ? [] : [specPath];
  }

  /**
   * Reads the push's head commit message from the event file, or from GitLab's
   * `CI_COMMIT_MESSAGE` where there is no event file.
   *
   * @returns the message, or `null` when neither is set or the event has no head commit.
   */
  private async readHeadCommitMessage(environment: NodeJS.ProcessEnv): Promise<string | null> {
    const eventPath = environment[eventPathVariable] ?? '';
    if (eventPath === '') {
      if (!this.parts.actionInputService.isGitlabCi(environment)) {
        return null;
      }
      const commitMessage = environment[gitlabCommitMessageVariable] ?? '';
      return commitMessage === '' ? null : commitMessage;
    }
    const event = JSON.parse(await readFile(eventPath, 'utf8')) as IPushEvent;
    return event.head_commit?.message ?? null;
  }

  private isGeneratedCommitMessage(message: string): boolean {
    const lines = message.split(/\r?\n/);
    return generatedCommitTrailerKeys.every((key) =>
      lines.some((line) => line.startsWith(`${key}: `)),
    );
  }
}
