import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  createStainlexCore,
  CryptoRandom,
  DiagnosticsDeltaService,
  DiffReportService,
  EnvService,
  type IStainlexCore,
  SystemClock,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { GitBranchService, GithubGitHost } from '@stainlex/repo';

import {
  createMergeModeRunner,
  createReleaseModeParts,
} from '../../apps/action/src/action.module.js';
import { eventPathVariable } from '../../apps/action/src/constants/build-mode.constant.js';
import { previewCommentAuthor } from '../../apps/action/src/constants/comment-mode.constant.js';
import { previewCommentFileName } from '../../apps/action/src/constants/preview-comment.constant.js';
import {
  apiUrlVariable,
  repositoryVariable,
} from '../../apps/action/src/constants/sync-mode.constant.js';
import type { IActionModeOutcome } from '../../apps/action/src/interfaces/i-action-mode-outcome.js';
import type { IPreviewComment } from '../../apps/action/src/interfaces/i-preview-comment.js';
import type { IReleaseEvent } from '../../apps/action/src/interfaces/i-release-event.js';
import { ActionInputService } from '../../apps/action/src/services/action-input.service.js';
import { CommitMessageBlockService } from '../../apps/action/src/services/commit-message-block.service.js';
import { GitlabPreviewNoteService } from '../../apps/action/src/services/gitlab-preview-note.service.js';
import { PreviewCommentRendererService } from '../../apps/action/src/services/preview-comment-renderer.service.js';
import { PreviewCommentService } from '../../apps/action/src/services/preview-comment.service.js';
import { PreviewModeService } from '../../apps/action/src/services/preview-mode.service.js';
import { createRecordingPacker } from '../../apps/action/src/services/preview-mode.spec-support.js';
import { ReleaseModeService } from '../../apps/action/src/services/release-mode.service.js';
import type {
  IC7Forge,
  IC7MergeEvent,
  IC7PreviewRun,
  IC7ReleaseRun,
} from './interfaces/i-c7-runs.js';
import { CommitMessageService } from '../../packages/release/src/services/commit-message.service.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { apiRepositoryName, specPullNumber } from './m6-success-criterion-7-support.js';

/** The fixed answer to "who wrote the preview comment": only this login's comment is read back. */
const botToken = 'bot-token';

/** Wires the `preview` mode over the real pipeline, with a packer that packs nothing (no npm install). */
function createPreviewMode(core: IStainlexCore): PreviewModeService {
  const { diagnosticJsonService } = createDiagnosticsModule();
  const diffReportService = new DiffReportService(diagnosticJsonService);
  return new PreviewModeService({
    stainlexCore: core,
    diffReportService,
    previewCommentService: new PreviewCommentService(
      new DiagnosticsDeltaService(diagnosticJsonService),
      diffReportService,
      new CommitMessageService(),
    ),
    artefactPackService: createRecordingPacker(),
    actionInputService: new ActionInputService(),
    gitBranchService: new GitBranchService(
      new ChildProcessService(new EnvService(), childProcessKillGraceMs),
      'git',
    ),
    gitlabPreviewNoteService: new GitlabPreviewNoteService(
      new PreviewCommentRendererService(new CommitMessageBlockService()),
    ),
  });
}

/** The real pipeline, with the SDK's own test step skipped as the merge acceptance spec skips it. */
function createCore(): IStainlexCore {
  return createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
}

/**
 * Runs the preview on the spec change's branch, then posts its comment to the pull request as the
 * privileged comment job does.
 *
 * @param api - the scripted forge.
 * @param apiPath - the API repository's checkout, at the pull request's head.
 * @param previewDirectory - where the preview writes its documents.
 * @returns the preview's outcome and the comment document it wrote.
 */
export async function runPreviewAndComment(
  api: IScriptedGithubApi,
  apiPath: string,
  previewDirectory: string,
): Promise<IC7PreviewRun> {
  const inputService = new ActionInputService();
  const outcome = await createPreviewMode(createCore()).run(
    inputService.readInputs({ INPUT_OUTPUT_DIR: previewDirectory }),
    { GITHUB_WORKSPACE: apiPath, GITHUB_BASE_REF: 'main', GITHUB_HEAD_REF: 'spec-change' },
  );
  const comment = JSON.parse(
    readFileSync(join(previewDirectory, previewCommentFileName), 'utf8'),
  ) as IPreviewComment;
  api.authenticateAs(botToken, previewCommentAuthor);
  await new PreviewCommentRendererService(new CommitMessageBlockService()).upsert(
    new GithubGitHost({
      owner: 'o',
      repository: 'r',
      tokenInput: botToken,
      environmentToken: undefined,
      apiBaseUrl: api.origin,
    }),
    String(specPullNumber),
    comment,
  );
  return { outcome, comment };
}

/** Writes an event file and returns the environment of the run it started. */
function writeEvent(
  eventPath: string,
  event: IReleaseEvent | IC7MergeEvent,
  forge: IC7Forge,
): NodeJS.ProcessEnv {
  writeFileSync(eventPath, JSON.stringify(event));
  return {
    [eventPathVariable]: eventPath,
    [repositoryVariable]: forge.repository,
    [apiUrlVariable]: forge.api.origin,
  };
}

/**
 * Runs the `merge` mode as the merge of the spec change at the checkout's `HEAD` starts it.
 *
 * @param root - the scenario's scratch directory.
 * @param apiPath - the API repository's checkout, at the merge commit.
 * @param mergeCommit - the merge commit.
 * @param api - the scripted forge, which holds the preview comment.
 * @returns the mode's outcome.
 */
export function runMerge(
  root: string,
  apiPath: string,
  mergeCommit: string,
  api: IScriptedGithubApi,
): Promise<IActionModeOutcome> {
  const core = createCore();
  const inputService = new ActionInputService();
  const runner = createMergeModeRunner(
    {
      build: (request) => core.build({ ...request, isTestStepSkipped: true }),
      diff: (request) => core.diff(request),
    },
    inputService,
    apiPath,
  );
  const event = {
    pull_request: { number: specPullNumber, merged: true, merge_commit_sha: mergeCommit },
  };
  return runner.run(
    inputService.readInputs({ INPUT_GITHUB_TOKEN: 'token' }),
    writeEvent(join(root, 'merge-event.json'), event, { repository: apiRepositoryName, api }),
  );
}

/**
 * Runs the `release` mode in the SDK checkout for one event.
 *
 * @param root - the scenario's scratch directory.
 * @param request - the SDK checkout, the config, the repository name, the event and its file name.
 * @param api - the scripted forge, which holds the SDK repository's release PR.
 * @returns the mode's outcome.
 */
export function runRelease(
  root: string,
  request: IC7ReleaseRun,
  api: IScriptedGithubApi,
): Promise<IActionModeOutcome> {
  const inputService = new ActionInputService();
  const runner = new ReleaseModeService({
    ...createReleaseModeParts(inputService, request.sdkCheckout),
    createHost: (settings): GithubGitHost =>
      new GithubGitHost({ ...settings, uploadBaseUrl: api.origin }),
  });
  return runner.run(
    inputService.readInputs({ INPUT_CONFIG_PATH: request.configPath, INPUT_GITHUB_TOKEN: 'token' }),
    writeEvent(join(root, `${request.name}.json`), request.event, {
      repository: request.repository,
      api,
    }),
  );
}
