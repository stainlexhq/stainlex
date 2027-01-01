import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticsDeltaService,
  DiffReportService,
  type IBuildOutcome,
  type IBuildRequest,
  type IDiffOutcome,
  type IDiffRequest,
  type IStainlexCore,
  type ITargetOutputPath,
} from '@stainlex/core';
import {
  createDiagnosticsModule,
  DiagnosticSeverity,
  DomainException,
  FailOnThreshold,
} from '@stainlex/diagnostics';
import { CommitMessageService } from '@stainlex/release';
import { GithubGitHost, RevisionNotFoundException } from '@stainlex/repo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GithubFakeClient } from '../../../../test/support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import {
  assertLoopbackBaseUrl,
  startScriptedGithubApi,
} from '../../../../test/support/scripted-github-api.mjs';
import { eventPathVariable } from '../constants/build-mode.constant.js';
import { previewCommentAuthor } from '../constants/comment-mode.constant.js';
import { configBranchNotMergedNote } from '../constants/merge-mode.constant.js';
import { apiUrlVariable, repositoryVariable } from '../constants/sync-mode.constant.js';
import { previewCommentMarker } from '../constants/preview-comment-markdown.constant.js';
import { MergeBaseMissingException } from '../exceptions/merge-base-missing.exception.js';
import { MergeSettingMissingException } from '../exceptions/merge-setting-missing.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import type { IPullRequestEventPull } from '../interfaces/i-pull-request-event.js';
import { ActionInputService } from './action-input.service.js';
import { CommitMessageBlockService } from './commit-message-block.service.js';
import { CommitMessageFromDiffService } from './commit-message-from-diff.service.js';
import { MergeModeService } from './merge-mode.service.js';
import { PreviewCommentService } from './preview-comment.service.js';

/**
 * M6 task 590's merge mode with the pipeline stubbed and the preview comment on the scripted GitHub
 * API (567): which message each target's generated commit gets, and when the computed one is used.
 */

/** The message 574 computes from an empty SDK-model diff: Stainless's own default. */
const computedMessage = 'feat(api): api update';

const mergeCommit = 'a'.repeat(40);

/**
 * A pipeline that records its requests. Its build asks the commit-message source about the targets
 * it "built", as the integration does, and turns a deliberate failure into the outcome's `error`.
 */
class StubCore implements Pick<IStainlexCore, 'build' | 'diff'> {
  readonly buildRequests: IBuildRequest[] = [];
  readonly diffRequests: IDiffRequest[] = [];

  /** The targets the build reports as built, with their clones. */
  builtTargets: ITargetOutputPath[] = ['typescript', 'python'].map((target) => ({
    target,
    outputPath: `/sdks/${target}`,
  }));

  /** The messages the source gave the build. */
  messages: ReadonlyMap<string, string> = new Map();

  /** What the diff throws, when set. */
  diffFailure: DomainException | null = null;

  async build(request: IBuildRequest): Promise<IBuildOutcome> {
    this.buildRequests.push(request);
    let error: DomainException | null = null;
    try {
      this.messages =
        (await request.commitMessageSource?.resolveMessages(this.builtTargets)) ?? new Map();
    } catch (failure) {
      if (!(failure instanceof DomainException)) {
        throw failure;
      }
      error = failure;
    }
    return { diagnostics: [], isFailing: false, writtenTargets: [], failedTargets: [], error };
  }

  diff(request: IDiffRequest): Promise<IDiffOutcome> {
    this.diffRequests.push(request);
    if (this.diffFailure !== null) {
      return Promise.reject(this.diffFailure);
    }
    return Promise.resolve({
      base: request.base,
      head: request.head,
      targets: [],
      modelDiff: { addedMethods: [], removedMethods: [], changedMethods: [], changedDefaults: [] },
      baselines: [],
      diagnostics: [],
      acknowledged: [],
      isFailing: false,
      baseBuildDiagnostics: [],
      headBuildDiagnostics: [],
    });
  }
}

function inputsOf(values: Record<string, string>): IActionInputs {
  return {
    values: new Map(Object.entries(values)),
    failOn: FailOnThreshold.error,
    guessConfig: false,
    multipleCommitMessages: null,
    makeComment: true,
    pushConfigBranch: false,
    ignoredInputs: [],
  };
}

const blocks = new CommitMessageBlockService();
const fake = new GithubFakeClient();
let api: IScriptedGithubApi;
let root: string;
let core: StubCore;
let service: MergeModeService;
let environment: NodeJS.ProcessEnv;

/** The comment service, recording which target each computed message was written for. */
class RecordingPreviewCommentService extends PreviewCommentService {
  readonly messageTargets: Array<string | null> = [];

  override writeCommitMessage(outcome: IDiffOutcome, target: string | null): string {
    this.messageTargets.push(target);
    return super.writeCommitMessage(outcome, target);
  }
}

let previewCommentService: RecordingPreviewCommentService;

/** The head and base of a pull request from a branch of the repository itself. */
const sameRepositoryBranches: Pick<IPullRequestEventPull, 'head' | 'base'> = {
  head: { repo: { full_name: 'o/r' } },
  base: { repo: { full_name: 'o/r' } },
};

/** Writes the event file of a closed pull request. */
function writeEvent(pullRequest: IPullRequestEventPull | null): void {
  const eventPath = join(root, 'event.json');
  writeFileSync(
    eventPath,
    JSON.stringify(pullRequest === null ? {} : { pull_request: pullRequest }),
  );
  environment = {
    [eventPathVariable]: eventPath,
    [repositoryVariable]: 'o/r',
    [apiUrlVariable]: api.origin,
  };
}

/** Posts the preview comment on pull request 7 as the privileged job would, then as edited. */
async function postComment(body: string): Promise<void> {
  api.authenticateAs('bot-token', previewCommentAuthor);
  const botHost = new GithubGitHost({
    owner: 'o',
    repository: 'r',
    tokenInput: 'bot-token',
    environmentToken: undefined,
    apiBaseUrl: api.origin,
  });
  await botHost.upsertComment('7', previewCommentMarker, body);
}

/** Runs the mode with these inputs. */
function runMerge(
  values: Record<string, string> = { github_token: 't' },
): Promise<IActionModeOutcome> {
  return service.run(inputsOf(values), environment);
}

/** The commit message each target's build was given, by target. */
function readBuiltMessages(): Record<string, string> {
  return Object.fromEntries(core.messages);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'stainlex-merge-mode-spec-'));
  api = await startScriptedGithubApi();
  fake.api = api;
  assertLoopbackBaseUrl(api.origin);
  core = new StubCore();
  const { diagnosticJsonService } = createDiagnosticsModule();
  previewCommentService = new RecordingPreviewCommentService(
    new DiagnosticsDeltaService(diagnosticJsonService),
    new DiffReportService(diagnosticJsonService),
    new CommitMessageService(),
  );
  service = new MergeModeService({
    stainlexCore: core,
    actionInputService: new ActionInputService(),
    commitMessageBlockService: blocks,
    commitMessageFromDiffService: new CommitMessageFromDiffService(core, previewCommentService),
    startDirectory: root,
  });
  writeEvent({ ...sameRepositoryBranches, number: 7, merged: true, merge_commit_sha: mergeCommit });
});

afterEach(async () => {
  await fake.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('MergeModeService: the edited messages', () => {
  it('builds, integrates and pushes with each target block as edited, without a diff', async () => {
    await postComment(
      [
        'prose',
        blocks.writeBlock('typescript', 'feat(typescript): edited'),
        blocks.writeBlock('python', 'fix(python): edited too'),
      ].join('\n'),
    );

    const outcome = await runMerge();
    const messages = readBuiltMessages();

    expect(outcome).toEqual({ diagnostics: [configBranchNotMergedNote], error: null });
    expect(messages).toEqual({
      typescript: 'feat(typescript): edited',
      python: 'fix(python): edited too',
    });
    expect(core.buildRequests[0]).toMatchObject({
      startDirectory: root,
      isIntegrating: true,
      isPushing: true,
      isResuming: false,
      isTestStepSkipped: false,
    });
    expect(core.diffRequests).toEqual([]);
  });

  it('gives the shared block to every target that has no block of its own', async () => {
    await postComment(
      `${blocks.writeBlock(null, 'feat: shared')}\n${blocks.writeBlock('python', 'fix: own')}`,
    );

    await runMerge();
    expect(readBuiltMessages()).toEqual({ typescript: 'feat: shared', python: 'fix: own' });
  });

  it('computes the message for a target with no block or an emptied one, diffing from the merge commit first parent', async () => {
    await postComment(
      `${blocks.writeBlock('typescript', '')}\n${blocks.writeBlock('python', 'fix: kept')}`,
    );

    const outcome = await runMerge();
    const messages = readBuiltMessages();

    expect(outcome.diagnostics).toEqual([configBranchNotMergedNote]);
    expect(messages).toEqual({ typescript: computedMessage, python: 'fix: kept' });
    expect(core.diffRequests).toHaveLength(1);
    expect(core.diffRequests[0]).toMatchObject({
      startDirectory: root,
      base: `${mergeCommit}^1`,
      head: null,
      isBreaking: true,
    });
  });

  it('computes every message, with no Warning, when the pull request has no preview comment', async () => {
    await fake.send('POST', '/repos/o/r/issues/7/comments', { body: 'a person wrote this' });

    const outcome = await runMerge();
    const messages = readBuiltMessages();

    expect(outcome).toEqual({ diagnostics: [configBranchNotMergedNote], error: null });
    expect(messages).toEqual({ typescript: computedMessage, python: computedMessage });
    expect(previewCommentService.messageTargets).toEqual(['typescript', 'python']);
  });
});

describe('MergeModeService: an unreadable block', () => {
  it.each([
    [
      'a fence that never closes',
      '<!-- stainlex:commit-message target=python -->\n```text\nfix: open',
      5,
    ],
    [
      'two blocks for one target',
      `${blocks.writeBlock('python', 'a')}\n${blocks.writeBlock('python', 'b')}`,
      9,
    ],
  ])(
    'raises the Warning and uses the computed message for every target: %s',
    async (_case, body, line) => {
      await postComment(`${blocks.writeBlock('typescript', 'feat: edited')}\n${body}`);

      const outcome = await runMerge();
      const messages = readBuiltMessages();

      expect(outcome.error).toBeNull();
      expect(outcome.diagnostics).toEqual([
        expect.objectContaining({
          code: 'Action/CommitMessageUnreadable',
          severity: DiagnosticSeverity.warning,
          message: expect.stringContaining(
            `The commit-message block at line ${String(line)} of the preview comment`,
          ) as string,
        }),
        configBranchNotMergedNote,
      ]);
      expect(messages).toEqual({ typescript: computedMessage, python: computedMessage });
    },
  );
});

describe("MergeModeService: push mode's hand-off", () => {
  it('integrates the pull request push mode found, reading no event, with push mode inputs noted as its own', async () => {
    await postComment(blocks.writeBlock('typescript', 'feat(typescript): edited'));
    delete environment[eventPathVariable];

    const outcome = await service.runMerged(
      inputsOf({ github_token: 't', preview_comment_author: previewCommentAuthor }),
      environment,
      { id: '7', mergeCommit },
    );

    expect(outcome).toEqual({ diagnostics: [configBranchNotMergedNote], error: null });
    expect(readBuiltMessages()).toEqual({
      typescript: 'feat(typescript): edited',
      python: computedMessage,
    });
    expect(core.diffRequests.map(({ base }) => base)).toEqual([`${mergeCommit}^1`]);
  });

  it('ignores a marked comment another login wrote, computing every message', async () => {
    await fake.send('POST', '/repos/o/r/issues/7/comments', {
      body: `<!-- ${previewCommentMarker} -->\n${blocks.writeBlock(null, 'feat!: planted')}`,
    });

    const outcome = await service.runMerged(inputsOf({ github_token: 't' }), environment, {
      id: '7',
      mergeCommit,
    });

    expect(outcome).toEqual({ diagnostics: [configBranchNotMergedNote], error: null });
    expect(readBuiltMessages()).toEqual({
      typescript: computedMessage,
      python: computedMessage,
    });
  });
});

describe('MergeModeService: the run', () => {
  it('builds nothing for a pull request closed without merging, and still notes an unused input', async () => {
    writeEvent({ ...sameRepositoryBranches, number: 7, merged: false, merge_commit_sha: null });

    const outcome = await runMerge({ github_token: 't', base_branch: 'main' });

    expect(core.buildRequests).toEqual([]);
    expect(outcome.error).toBeNull();
    expect(outcome.diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Action/InputNotUsed',
        '`base_branch` is set but merge mode does not use it, so it had no effect.',
      ],
    ]);
  });

  it('merges the merge_branch config branch into each integrated branch, raising no Note for it (F37, F40)', async () => {
    const outcome = await runMerge({ github_token: 't', merge_branch: 'preview/feature-x' });

    expect(core.buildRequests).toEqual([
      expect.objectContaining({
        isIntegrating: true,
        isPushing: true,
        mergedConfigBranch: 'preview/feature-x',
      }),
    ]);
    expect(outcome.diagnostics).toEqual([]);
  });

  it('merges no config branch when merge_branch is unset, and says so with the ConfigBranchNotMerged Note (P1)', async () => {
    const outcome = await runMerge();

    expect(core.buildRequests).toHaveLength(1);
    expect(core.buildRequests[0]).not.toHaveProperty('mergedConfigBranch');
    expect(outcome.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Action/ConfigBranchNotMerged', DiagnosticSeverity.note],
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('`merge_branch` is not set');
  });

  it('refuses a run that no pull_request event started, building nothing', async () => {
    writeEvent(null);

    const outcome = await runMerge();

    expect(outcome.error).toBeInstanceOf(MergeSettingMissingException);
    expect(core.buildRequests).toEqual([]);
  });

  it('refuses a run with no repository variable, building nothing', async () => {
    delete environment[repositoryVariable];

    const outcome = await runMerge();

    expect(outcome.error).toMatchObject({ setting: repositoryVariable });
    expect(core.buildRequests).toEqual([]);
  });

  it('computes one shared message when multiple_commit_messages is false', async () => {
    const outcome = await service.run(
      { ...inputsOf({ github_token: 't' }), multipleCommitMessages: false },
      environment,
    );

    expect(outcome.error).toBeNull();
    expect(readBuiltMessages()).toEqual({
      typescript: computedMessage,
      python: computedMessage,
    });
    expect(previewCommentService.messageTargets).toEqual([null, null]);
  });

  it('raises MergeBaseMissingException naming fetch-depth when the first parent is not checked out, committing nothing', async () => {
    core.diffFailure = new RevisionNotFoundException(root, `${mergeCommit}^1`);

    const outcome = await runMerge();

    expect(outcome.error).toBeInstanceOf(MergeBaseMissingException);
    expect(outcome.error?.message).toContain('fetch-depth: 2');
    expect(readBuiltMessages()).toEqual({});
  });

  it('passes on a revision error about any other revision unchanged', async () => {
    const failure = new RevisionNotFoundException(root, 'elsewhere');
    core.diffFailure = failure;

    expect((await runMerge()).error).toBe(failure);
  });
});

describe('MergeModeService: the targets asked about', () => {
  it('asks only about the built targets, so a disabled one never forces the diff', async () => {
    core.builtTargets = [{ target: 'typescript', outputPath: '/sdks/typescript' }];
    await postComment(blocks.writeBlock('typescript', 'feat: edited'));

    const outcome = await runMerge();

    expect(outcome).toEqual({ diagnostics: [configBranchNotMergedNote], error: null });
    expect(readBuiltMessages()).toEqual({ typescript: 'feat: edited' });
    expect(core.diffRequests).toEqual([]);
  });

  it("checks each built target's baseline against its own SDK repository, as preview does", async () => {
    await runMerge();

    expect(core.diffRequests[0]?.sdkRepositoryByTarget).toEqual(
      new Map([
        ['typescript', '/sdks/typescript'],
        ['python', '/sdks/python'],
      ]),
    );
  });
});
