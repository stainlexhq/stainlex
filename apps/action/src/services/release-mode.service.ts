import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { DomainException } from '@stainlex/diagnostics';
import {
  changelogFileName,
  releaseBranchPrefix,
  ReleaseFileInvalidException,
  releaseConfigFileName,
  ReleasePublicationService,
  releaseSourceBranch,
} from '@stainlex/release';
import { productionRemote, ReviewRequestState } from '@stainlex/repo';

import { eventPathVariable } from '../constants/build-mode.constant.js';
import {
  defaultServerUrl,
  pullRequestClosedAction,
  pullRequestEditedAction,
  releaseModeInputs,
  serverUrlVariable,
} from '../constants/release-mode.constant.js';
import { repositoryVariable } from '../constants/sync-mode.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { ReleaseModeRefusedException } from '../exceptions/release-mode-refused.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import type { IActionModeRunner } from '../interfaces/i-action-mode-runner.js';
import type {
  IReleaseEvent,
  IReleaseEventPullRequest,
  IReleaseEventRepository,
} from '../interfaces/i-release-event.js';
import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import type { IReleaseRunContext } from '../interfaces/i-release-run-context.js';
import { CliReleaseBumpService } from './cli-release-bump.service.js';
import { ReleasePullRequestUpdateService } from './release-pull-request-update.service.js';

/**
 * The action's `release` mode (F38, F40; M6 design §3.2.9; M6 task 591), run in the SDK repository.
 *
 * @remarks
 * What it does depends on the event that started the run, read from `GITHUB_EVENT_PATH`
 * (`webhook-push`, `webhook-pull-request-edited` and `webhook-pull-request-closed` in the pinned
 * description at `e4d3628f`):
 * - **a push** (to `next`), or a run with no event file: keep the release PR current;
 * - **an edited release PR whose title changed**: the same, so a person's title override re-renders
 *   the branch at that version (F38 "Overrides");
 * - **a merged release PR into the release branch**: tag the merge commit and create the release
 *   with 576's `ReleasePublicationService`, its pre-release flag and assets from the config; for a
 *   Go SDK, raise its CLI to the version (M10 task 833). A CLI's programs are never its assets: the
 *   tag starts `publish-release.yml`, whose GoReleaser uploads them to this release (task 822);
 * - **anything else** (another PR, a closed but unmerged release PR, a body-only edit, a push to
 *   another branch): nothing, with no forge write.
 *
 * A release PR is one whose head branch starts with `release-please--branches--`. Every typed
 * failure ends the run with that failure and the findings so far, as the other modes do.
 */
export class ReleaseModeService implements IActionModeRunner {
  /** Keeps the release PR current. */
  private readonly updates: ReleasePullRequestUpdateService;

  /** Raises the CLI to a Go SDK release. */
  private readonly cliBumps: CliReleaseBumpService;

  /**
   * @param parts - the inputs, the config, git, the forge and the release rules.
   */
  constructor(private readonly parts: IReleaseModeParts) {
    this.updates = new ReleasePullRequestUpdateService(parts);
    this.cliBumps = new CliReleaseBumpService(parts);
  }

  /**
   * Runs the mode once.
   *
   * @param inputs - the action's inputs; `config_path` is required.
   * @param environment - the process environment: the event file, the repository, the token.
   * @returns the Notes for inputs this mode does not use, every finding of the run, and the typed
   *   failure that stopped it, if any. Anything else is a fault and is thrown.
   */
  async run(inputs: IActionInputs, environment: NodeJS.ProcessEnv): Promise<IActionModeOutcome> {
    const notes = this.parts.actionInputService.toUnusedInputNotes(
      inputs,
      ActionMode.release,
      releaseModeInputs,
    );
    const collector = this.parts.diagnosticsModule.createCollector();
    let error: DomainException | null = null;
    try {
      await this.runEvent(inputs, environment, collector);
    } catch (failure) {
      if (!(failure instanceof DomainException)) {
        throw failure;
      }
      error = failure;
    }
    return { diagnostics: [...notes, ...collector.list()], error };
  }

  /**
   * Reads the event and does what it calls for: nothing for an event that is not the release's,
   * before the config is read, else keeps the release PR current or publishes the merged one.
   */
  private async runEvent(
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
    collector: IReleaseRunContext['collector'],
  ): Promise<void> {
    const event = await this.readEvent(environment);
    const repository = environment[repositoryVariable] ?? '';
    if (event !== null && !this.isReleaseEvent(event, repository)) {
      return;
    }
    await this.handleReleaseEvent(this.resolveContext(inputs, environment, collector), event);
  }

  /**
   * Acts on an event that is the release's: a push or a title edit keeps the release PR current; a
   * merged release PR into the release branch is published.
   *
   * @param context - the run's context.
   * @param event - the event, or `null` for a run with no event file, which keeps the PR current.
   */
  private async handleReleaseEvent(
    context: IReleaseRunContext,
    event: IReleaseEvent | null,
  ): Promise<void> {
    const pullRequest = event?.pull_request;
    if (pullRequest === undefined || event?.action === pullRequestEditedAction) {
      await this.updates.updatePullRequest(context);
    } else if (pullRequest.base.ref === context.target.releaseBranch) {
      await this.publishRelease(context, pullRequest);
    }
  }

  /**
   * Whether an event is the release's: a push to `next`, a title edit of a release PR, or a merged
   * release PR. A release PR's head branch starts with `release-please--branches--` and is in the
   * repository the run is in, so a fork's branch of that name never passes (`pull_request.head.repo`,
   * the pinned `repository` schema's `full_name`, compared ignoring case).
   *
   * @param event - the event that started the run.
   * @param repository - `owner/repo`, the repository the run is in.
   * @returns `false` for any other event: another PR, a fork's PR, a release PR closed unmerged, a
   *   body-only edit, or a push to another branch.
   */
  private isReleaseEvent(event: IReleaseEvent, repository: string): boolean {
    const pullRequest = event.pull_request;
    if (pullRequest === undefined) {
      return event.ref === undefined || event.ref === `refs/heads/${releaseSourceBranch}`;
    }
    const { head } = pullRequest;
    const isOwnReleaseHead =
      head.ref.startsWith(releaseBranchPrefix) && this.isSameRepository(head.repo, repository);
    return isOwnReleaseHead && this.isReleaseAction(event, pullRequest);
  }

  /**
   * Whether a release PR's event is one release mode acts on: a title edit or a merge.
   *
   * @param event - the event.
   * @param pullRequest - its pull request.
   * @returns `false` for a body-only edit or a close without a merge.
   */
  private isReleaseAction(event: IReleaseEvent, pullRequest: IReleaseEventPullRequest): boolean {
    const isTitleEdit =
      event.action === pullRequestEditedAction && event.changes?.title !== undefined;
    const isMerge = event.action === pullRequestClosedAction && pullRequest.merged === true;
    return isTitleEdit || isMerge;
  }

  /**
   * Whether a branch's repository is the one the run is in, ignoring case.
   *
   * @param branchRepository - the repository the event names for the branch.
   * @param repository - `owner/repo`, the repository the run is in.
   * @returns whether they are the same repository.
   */
  private isSameRepository(branchRepository: IReleaseEventRepository, repository: string): boolean {
    return branchRepository.full_name.toLowerCase() === repository.toLowerCase();
  }

  /**
   * Tags the merge commit and creates the release, reading the release files at that commit.
   *
   * @throws ReleaseModeRefusedException when the event names no merge commit.
   * @throws ReleaseFileInvalidException when the merge commit has no `release-please-config.json`
   *   or `CHANGELOG.md`.
   */
  private async publishRelease(
    context: IReleaseRunContext,
    pullRequest: IReleaseEventPullRequest,
  ): Promise<void> {
    const releaseCommit = pullRequest.merge_commit_sha;
    if (releaseCommit === null) {
      throw new ReleaseModeRefusedException(
        `the merged release PR #${String(pullRequest.number)} has no merge commit`,
      );
    }
    const { repositoryPath, collector, target } = context;
    await this.parts.gitRepositoryService.fetch(repositoryPath, productionRemote);
    const configText = await this.readFileAtOrThrow(context, releaseCommit, releaseConfigFileName);
    const changelog = await this.readFileAtOrThrow(context, releaseCommit, changelogFileName);
    const publication = new ReleasePublicationService(
      context.host,
      this.parts.gitTagService,
      this.parts.releasePullRequestParts.titles,
    );
    const { version } = await publication.publish({
      mergedRequest: {
        id: String(pullRequest.number),
        url: null,
        title: pullRequest.title,
        body: pullRequest.body ?? '',
        head: pullRequest.head.ref,
        base: pullRequest.base.ref,
        reviewers: [],
        state: ReviewRequestState.merged,
        headCommit: pullRequest.head.sha,
        createdAt: null,
      },
      config: this.parts.releaseConfigService.read(configText, releaseConfigFileName, collector),
      repositoryPath,
      remote: productionRemote,
      releaseCommit,
      changelog,
      prerelease: target.prerelease,
      assets: await this.parts.releaseTargetService.readAssets(
        repositoryPath,
        releaseCommit,
        target.assets,
      ),
    });
    await this.cliBumps.bumpCli(context, { commit: releaseCommit, version });
  }

  private async readFileAtOrThrow(
    context: IReleaseRunContext,
    revision: string,
    path: string,
  ): Promise<string> {
    const { history } = this.parts.gitRepositoryService;
    const text = await history.readFileAt(context.repositoryPath, revision, path);
    if (text === null) {
      throw new ReleaseFileInvalidException(path, `the file does not exist at ${revision}`);
    }
    return text;
  }

  /**
   * Resolves the repository, its target from `stainless.yml`, and the forge.
   *
   * @throws ReleaseModeRefusedException when `config_path` or `GITHUB_REPOSITORY` is not set.
   */
  private resolveContext(
    inputs: IActionInputs,
    environment: NodeJS.ProcessEnv,
    collector: IReleaseRunContext['collector'],
  ): IReleaseRunContext {
    const configPath = inputs.values.get('config_path') ?? '';
    const repository = environment[repositoryVariable] ?? '';
    if (configPath === '' || repository === '') {
      throw new ReleaseModeRefusedException(
        `it needs the config_path input and ${repositoryVariable}`,
      );
    }
    const serverUrl = environment[serverUrlVariable] ?? '';
    return {
      repositoryPath: this.parts.repositoryPath,
      repositoryUrl: `${serverUrl === '' ? defaultServerUrl : serverUrl}/${repository}`,
      target: this.parts.releaseTargetService.resolveTarget(
        resolve(this.parts.repositoryPath, configPath),
        repository,
        collector,
      ),
      cliPath: this.readCliPath(inputs),
      host: this.parts.createHost(
        this.parts.actionInputService.toGithubHostSettings(repository, inputs, environment),
      ),
      collector,
    };
  }

  /** The checkout `cli_path` names, or `null` when it is unset or empty. */
  private readCliPath(inputs: IActionInputs): string | null {
    const cliPath = inputs.values.get('cli_path') ?? '';
    return cliPath === '' ? null : cliPath;
  }

  /**
   * Reads the event that started the run.
   *
   * @returns the event, or `null` when no event file is named (a manual or local run).
   */
  private async readEvent(environment: NodeJS.ProcessEnv): Promise<IReleaseEvent | null> {
    const eventPath = environment[eventPathVariable] ?? '';
    return eventPath === ''
      ? null
      : (JSON.parse(await readFile(eventPath, 'utf8')) as IReleaseEvent);
  }
}
