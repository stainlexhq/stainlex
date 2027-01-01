import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { IDiffRequest } from '@stainlex/core';
import { DiagnosticSeverity, DomainException, type IDiagnostic } from '@stainlex/diagnostics';

import { eventPathVariable } from '../constants/build-mode.constant.js';
import {
  gitlabPreviewUnusedInputReasons,
  gitlabProjectDirectoryVariable,
  gitlabSourceBranchVariable,
  gitlabTargetBranchVariable,
} from '../constants/gitlab-ci.constant.js';
import {
  defaultPreviewDirectoryName,
  diffResultFileName,
  previewCommentFileName,
  previewModeInputs,
  previewSdkDirectoryName,
} from '../constants/preview-comment.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { PreviewRefMissingException } from '../exceptions/preview-ref-missing.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import type { IActionModeRunner } from '../interfaces/i-action-mode-runner.js';
import type { IPreviewCommentRequest } from '../interfaces/i-preview-comment-request.js';
import type { IPreviewResult } from '../interfaces/i-preview-result.js';
import type { IPreviewContext } from '../interfaces/i-preview-context.js';
import type { IPreviewModeParts } from '../interfaces/i-preview-mode-parts.js';
import type { IPreviewTarget } from '../interfaces/i-preview-target.js';
import type { IPullRequestEvent } from '../interfaces/i-pull-request-event.js';

/**
 * The variables the run's revisions and workspace are read from, in order: GitHub's, then GitLab's
 * (UNCONFIRMED, `gitlab-ci.constant.ts`). Neither is guessed.
 */
const workspaceVariables = ['GITHUB_WORKSPACE', gitlabProjectDirectoryVariable];
const headVariables = ['GITHUB_HEAD_REF', gitlabSourceBranchVariable];
const baseVariables = ['GITHUB_BASE_REF', gitlabTargetBranchVariable];

/** Where the base revision is read from, in order: the two inputs, then the variables. */
const baseRevisionSources = ['base_revision', 'base_branch', ...baseVariables];

/**
 * The `preview` mode (F40, M6 design §3.2.9): on a pull request, builds the base and the head,
 * reports the diagnostics delta, the SDK diff and F41's result, packs each target's artefact and
 * writes `preview-comment.json`.
 *
 * @remarks
 * - The base and the head are built and compared once, by `stainlex diff --breaking`'s own pipeline
 *   (544), the head being the checked-out working tree, so F41's result here is that command's
 *   document, byte for byte (`diff-result.json`, F41 acceptance 4).
 * - Each target's baseline compile check reads that target's own SDK repository: its workspace
 *   output path when that is a git repository (F37's production clone). A target without one is
 *   checked against its own base build's tests, never another target's repository.
 * - The head's SDKs are kept under `<output>/sdk/` for packing; the base's are not.
 * - The base revision is `base_revision`, else `base_branch`, else `GITHUB_BASE_REF` (GitLab:
 *   `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`); the head branch is `GITHUB_HEAD_REF` (GitLab:
 *   `CI_MERGE_REQUEST_SOURCE_BRANCH_NAME`). GitHub sets both variables only on `pull_request` and
 *   `pull_request_target` events (GitHub's default environment variables reference; not a pinned
 *   read, so UNCONFIRMED). Neither is guessed. The workspace is `GITHUB_WORKSPACE`, or the current
 *   directory for a run outside Actions.
 * - `multiple_commit_messages` (585's meaning: one editable commit message per SDK) gives one block
 *   per target when `true` and unset, and one block for every SDK when `false`. Per target when
 *   unset is a stainlex choice, UNCONFIRMED: the upstream action documents no default.
 * - `make_comment: false` composes the comment, for its diagnostics, but does not write
 *   `preview-comment.json`, so the workflow uploads nothing and the comment job posts nothing.
 *   Unset behaves as `true` (a stainlex choice, UNCONFIRMED).
 * - Under GitLab CI (M6b task 594) the comment document is always written, and one note is created
 *   or updated on the merge request unless `make_comment` is `false`.
 * - The diagnostics `fail_on` judges are an `Action/InputNotUsed` Note per set input preview does
 *   not use, the breaks the head did not acknowledge, the diagnostics the change introduced and
 *   each artefact that could not be packed. A deliberate failure is returned as the outcome's
 *   `error`, with the Notes.
 * - On a pull request from a fork (the event's head repository is not its base repository), it
 *   raises `Action/ForkPreviewReadOnly`: the run has no write token, so the preview is the CI
 *   artefacts and the comment document only, no preview branch is pushed, and the separate
 *   `workflow_run` job posts the comment (F40 "Safety", task 589). The mode itself never calls the
 *   forge, so a fork's run makes no request at all.
 */
export class PreviewModeService implements IActionModeRunner {
  /**
   * @param parts - the pipeline, the report, comment and input services and the packer.
   */
  constructor(private readonly parts: IPreviewModeParts) {}

  /** {@inheritDoc IActionModeRunner.run} */
  async run(inputs: IActionInputs, environment: NodeJS.ProcessEnv): Promise<IActionModeOutcome> {
    const isGitlab = this.parts.actionInputService.isGitlabCi(environment);
    const notes = this.parts.actionInputService.toUnusedInputNotes(
      inputs,
      ActionMode.preview,
      previewModeInputs,
      isGitlab ? gitlabPreviewUnusedInputReasons : undefined,
    );
    let diagnostics: readonly IDiagnostic[] = notes;
    try {
      const result = await this.preview(await this.resolveContext(inputs, environment, isGitlab));
      diagnostics = [...notes, ...result.diagnostics];
      if (isGitlab) {
        if (inputs.makeComment) {
          await this.parts.gitlabPreviewNoteService.upsertNote(environment, result.comment);
        }
      } else {
        diagnostics = [...diagnostics, ...(await this.resolveForkNotes(environment))];
      }
      return { diagnostics, error: null };
    } catch (error) {
      if (error instanceof DomainException) {
        return { diagnostics, error };
      }
      throw error;
    }
  }

  /**
   * Tells a fork's pull request from the event the runner wrote.
   *
   * @returns `Action/ForkPreviewReadOnly` when the head repository is not the base repository;
   *   nothing for a pull request in the same repository or a run with no pull request event.
   */
  private async resolveForkNotes(environment: NodeJS.ProcessEnv): Promise<IDiagnostic[]> {
    const eventPath = this.readVariable(environment, eventPathVariable);
    if (eventPath === undefined) {
      return [];
    }
    const event = JSON.parse(await readFile(eventPath, 'utf8')) as IPullRequestEvent;
    const pull = event.pull_request;
    if (pull === undefined || pull.head.repo.full_name === pull.base.repo.full_name) {
      return [];
    }
    return [
      {
        code: 'Action/ForkPreviewReadOnly',
        severity: DiagnosticSeverity.note,
        message:
          `This pull request comes from the fork \`${pull.head.repo.full_name}\`, so its preview ran ` +
          'without write tokens: it produced the CI artefacts and the comment document only, and no ' +
          'preview branch was pushed.',
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: 'Add the generated preview comment workflow, which posts the comment from a separate job.',
      },
    ];
  }

  /**
   * Diffs, packs and writes the two documents.
   *
   * @returns the comment document and the findings `fail_on` judges.
   */
  private async preview(context: IPreviewContext): Promise<IPreviewResult> {
    const outcome = await this.parts.stainlexCore.diff(context.diffRequest);
    await mkdir(context.previewDirectory, { recursive: true });
    await writeFile(
      join(context.previewDirectory, diffResultFileName),
      this.parts.diffReportService.renderJson(outcome),
    );
    const { previewCommentService, artefactPackService } = this.parts;
    const { isCommitMessagePerTarget } = context;
    const combinedMessage = previewCommentService.writeCommitMessage(outcome, null);
    const packDiagnostics: IDiagnostic[] = [];
    const targets: IPreviewTarget[] = [];
    for (const { target } of outcome.targets) {
      const packMessage = isCommitMessagePerTarget
        ? previewCommentService.writeCommitMessage(outcome, target)
        : combinedMessage;
      const packOutcome = await artefactPackService.pack({
        target,
        outputDirectory: join(context.previewDirectory, previewSdkDirectoryName, target),
        previewDirectory: context.previewDirectory,
        headRef: context.headRef,
        repositoryPath: context.outputPathByTarget.get(target) ?? null,
        commitMessage: packMessage,
      });
      targets.push({
        target,
        commitMessage: isCommitMessagePerTarget ? packMessage : null,
        artefact: packOutcome.artefact,
      });
      packDiagnostics.push(...packOutcome.diagnostics);
    }
    const request: IPreviewCommentRequest = {
      outcome,
      headRef: context.headRef,
      commitMessage: isCommitMessagePerTarget ? null : combinedMessage,
      targets,
    };
    return this.writeComment(context, request, packDiagnostics);
  }

  /**
   * Writes `preview-comment.json`, unless `make_comment` is `false` outside GitLab CI.
   *
   * @returns the comment document and the unacknowledged breaks, the introduced diagnostics and the
   *   packing failures.
   */
  private async writeComment(
    context: IPreviewContext,
    request: IPreviewCommentRequest,
    packDiagnostics: readonly IDiagnostic[],
  ): Promise<IPreviewResult> {
    const comment = this.parts.previewCommentService.compose(request);
    if (context.isCommentWritten) {
      await writeFile(
        join(context.previewDirectory, previewCommentFileName),
        `${JSON.stringify(comment, null, 2)}
`,
      );
    }
    return {
      comment,
      diagnostics: [
        ...comment.breaking.diagnostics,
        ...comment.diagnostics.introduced,
        ...packDiagnostics,
      ],
    };
  }

  /**
   * Reads the workspace, the revisions, the output directory and each target's SDK repository.
   *
   * @param isGitlab - whether the run is a GitLab CI job, which always writes the comment document.
   * @throws PreviewRefMissingException when there is no base revision or no head branch.
   */
  private async resolveContext(
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
    isGitlab: boolean,
  ): Promise<IPreviewContext> {
    const startDirectory = this.readFirstVariable(environment, workspaceVariables) ?? process.cwd();
    const base = await this.resolveBase(inputs, environment, startDirectory);
    const headRef = this.readFirstVariable(environment, headVariables);
    if (headRef === undefined) {
      throw new PreviewRefMissingException('the head branch', headVariables);
    }
    const previewDirectory = resolve(
      startDirectory,
      inputs.values.get('output_dir') ?? defaultPreviewDirectoryName,
    );
    const specPath = inputs.values.get('oas_path');
    const diffRequest: IDiffRequest = {
      startDirectory,
      configOverride: inputs.values.get('config_path') ?? null,
      specOverrides: specPath === undefined ? [] : [specPath],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: inputs.failOn,
      base,
      head: null,
      isBreaking: true,
      sdkRepository: null,
      headOutputRoot: join(previewDirectory, previewSdkDirectoryName),
    };
    const outputPathByTarget = this.resolveOutputPaths(diffRequest);
    return {
      diffRequest: {
        ...diffRequest,
        sdkRepositoryByTarget: new Map(
          [...outputPathByTarget].filter(([, path]) => existsSync(join(path, '.git'))),
        ),
      },
      headRef,
      previewDirectory,
      outputPathByTarget,
      isCommitMessagePerTarget: inputs.multipleCommitMessages ?? true,
      isCommentWritten: isGitlab || inputs.makeComment,
    };
  }

  /**
   * Picks the base revision: `base_revision` as written, else the branch that `base_branch` or the base
   * variables name.
   *
   * @remarks
   * `actions/checkout` leaves a pull request on a detached commit with its other branches under `origin`
   * only, so a branch the checkout has no local copy of is read there. UNCONFIRMED, not a pinned read.
   * @throws PreviewRefMissingException when none is set.
   */
  private async resolveBase(
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
    startDirectory: string,
  ): Promise<string> {
    const revision = inputs.values.get('base_revision');
    if (revision !== undefined) {
      return revision;
    }
    const branch =
      inputs.values.get('base_branch') ?? this.readFirstVariable(environment, baseVariables);
    if (branch === undefined) {
      throw new PreviewRefMissingException('a base revision', baseRevisionSources);
    }
    const isOn = async (prefix: string): Promise<boolean> =>
      (await this.parts.gitBranchService.findTip(startDirectory, `${prefix}/${branch}`)) !== null;
    const isOriginOnly = !(await isOn('refs/heads')) && (await isOn('refs/remotes/origin'));
    return isOriginOnly ? `origin/${branch}` : branch;
  }

  /**
   * Finds each target's workspace output path, resolved against the workspace root the paths are
   * relative to (which is not the start directory when the workspace file sits above it).
   *
   * @returns the absolute output path of each target the workspace names, by target.
   */
  private resolveOutputPaths(request: IDiffRequest): ReadonlyMap<string, string> {
    const { workspace, rootDirectory } = this.parts.stainlexCore.describeWorkspace({
      ...request,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });
    return new Map(
      workspace.targetOutputPaths.map(({ target, outputPath }) => [
        target,
        resolve(rootDirectory, outputPath),
      ]),
    );
  }

  /**
   * Reads the first of several environment variables that is set; empty is absent.
   *
   * @returns its value, or `undefined`.
   */
  private readFirstVariable(
    environment: NodeJS.ProcessEnv,
    names: readonly string[],
  ): string | undefined {
    return names
      .map((name) => this.readVariable(environment, name))
      .find((value) => value !== undefined);
  }

  /**
   * Reads one environment variable; empty is absent.
   *
   * @returns its value, or `undefined`.
   */
  private readVariable(environment: NodeJS.ProcessEnv, name: string): string | undefined {
    const value = environment[name];
    return value === undefined || value === '' ? undefined : value;
  }
}
