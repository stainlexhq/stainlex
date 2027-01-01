import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cliResultSchemaVersion } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import {
  assertLoopbackBaseUrl,
  startScriptedGithubApi,
} from '../../../../test/support/scripted-github-api.mjs';
import { honouredActionInputs } from '../constants/action-inputs.constant.js';
import {
  previewCommentFileName,
  previewCommentSchemaVersion,
} from '../constants/preview-comment.constant.js';
import {
  previewCommentMarker,
  previewDocumentMaxBytes,
} from '../constants/preview-comment-markdown.constant.js';
import { PreviewCommentRefusedException } from '../exceptions/preview-comment-refused.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IPreviewComment } from '../interfaces/i-preview-comment.js';
import type { IWorkflowRunEvent } from '../interfaces/i-workflow-run-event.js';
import { ActionInputService } from './action-input.service.js';
import { CommentModeService } from './comment-mode.service.js';
import { CommitMessageBlockService } from './commit-message-block.service.js';
import { PreviewCommentRendererService } from './preview-comment-renderer.service.js';

/**
 * M6 task 589: the privileged `workflow_run` job's half of fork-safe previews. It reads the document
 * the unprivileged preview uploaded, refuses one that is oversized, not JSON, outside the schema or
 * about another branch before it makes any request, finds the pull request from the trusted event
 * alone, and upserts the one comment on the scripted GitHub API (567).
 */

/** The fake's fixed head commit for every pull request. */
const zeroSha = '0'.repeat(40);

/** The preview's head branch. */
const headRef = 'add-endpoint';

/** A valid comment document for `headRef`. */
function buildComment(): IPreviewComment {
  return {
    schemaVersion: previewCommentSchemaVersion,
    base: 'main',
    headRef,
    diagnostics: { introduced: [], fixed: [] },
    breaking: {
      schemaVersion: cliResultSchemaVersion,
      isFailing: false,
      base: 'main',
      head: null,
      targets: [],
      modelDiff: { addedMethods: [], removedMethods: [], changedMethods: [], changedDefaults: [] },
      baselines: [],
      diagnostics: [],
      acknowledged: [],
    },
    commitMessage: null,
    targets: [{ target: 'typescript', commitMessage: 'feat: add accounts.list', artefact: null }],
  };
}

describe('CommentModeService', () => {
  const actionInputService = new ActionInputService();
  const service = new CommentModeService(
    actionInputService,
    new PreviewCommentRendererService(new CommitMessageBlockService()),
  );
  let api: IScriptedGithubApi;
  let root = '';

  /** The inputs the generated comment workflow passes. */
  function createInputs(values: Readonly<Record<string, string>> = {}): IActionInputs {
    const environment = Object.fromEntries(
      Object.entries({ output_dir: root, github_token: 'token', ...values }).map(
        ([name, value]) => [`INPUT_${name.toUpperCase()}`, value],
      ),
    );
    return actionInputService.readInputs(environment);
  }

  /**
   * Writes a `workflow_run` event and returns the environment a runner would give the job.
   *
   * @param event - the event's `workflow_run`.
   */
  function writeEvent(event: IWorkflowRunEvent): NodeJS.ProcessEnv {
    const eventPath = join(root, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event));
    return {
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_API_URL: api.origin,
    };
  }

  /** A run of the preview workflow on a pull request from `headOwner`'s `headRef`. */
  function buildEvent(headOwner: string, headSha = zeroSha): IWorkflowRunEvent {
    return {
      workflow_run: {
        event: 'pull_request',
        head_branch: headRef,
        head_sha: headSha,
        head_repository: { full_name: `${headOwner}/r`, owner: { login: headOwner } },
      },
    };
  }

  /** Writes the downloaded document. */
  function writeDocument(text: string): void {
    writeFileSync(join(root, previewCommentFileName), text);
  }

  /**
   * The requests that changed something on the forge since the spec's own setup.
   *
   * @param setupCount - how many requests the setup made.
   */
  function listWriteRequests(setupCount: number): readonly string[] {
    return api
      .listRecordedRequests()
      .slice(setupCount)
      .filter(({ method }) => method !== 'GET')
      .map(({ method, path }) => `${method} ${path}`);
  }

  /** Opens the pull request the preview ran for, from `headOwner`'s branch. */
  async function openPull(headOwner: string): Promise<void> {
    await fetch(`${api.origin}/repos/o/r/pulls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 't', head: `${headOwner}:${headRef}`, base: 'main' }),
    });
  }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-589-comment-'));
    api = await startScriptedGithubApi();
    assertLoopbackBaseUrl(api.origin);
    api.authenticateAs('token', 'github-actions[bot]');
  });

  afterEach(async () => {
    await api.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('upserts one comment on the pull request the trusted event names, however often it runs', async () => {
    await openPull('o');
    writeDocument(JSON.stringify(buildComment()));
    const environment = writeEvent(buildEvent('o'));

    expect(await service.run(createInputs(), environment)).toEqual({
      diagnostics: [],
      error: null,
    });
    await service.run(createInputs(), environment);

    const comments = api.listComments('o', 'r', 1);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain(previewCommentMarker);
    expect(comments[0]?.body).toContain('feat: add accounts.list');
  });

  it("finds a fork's pull request by the event's head owner, branch and commit, and comments on it", async () => {
    await openPull('fork-owner');
    writeDocument(JSON.stringify(buildComment()));
    const setupCount = api.listRecordedRequests().length;

    const outcome = await service.run(createInputs(), writeEvent(buildEvent('fork-owner')));

    expect(outcome.error).toBeNull();
    expect(api.listComments('o', 'r', 1)).toHaveLength(1);
    expect(listWriteRequests(setupCount)).toEqual(['POST /repos/o/r/issues/1/comments']);
  });

  it.each([
    ['this repository', 'o'],
    ['a fork', 'fork-owner'],
  ])(
    'posts nothing for a late run from %s whose pull request has moved on, exits 0 with a Note',
    async (_name, owner) => {
      await openPull(owner);
      writeDocument(JSON.stringify(buildComment()));
      const environment = writeEvent(buildEvent(owner, 'a'.repeat(40)));
      const setupCount = api.listRecordedRequests().length;

      const outcome = await service.run(createInputs(), environment);

      expect(outcome.error).toBeNull();
      expect(outcome.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
        ['Action/PreviewCommentNotPosted', 'note'],
      ]);
      expect(listWriteRequests(setupCount)).toEqual([]);
    },
  );

  it('leaves a person’s comment that carries the marker alone, and posts and updates its own', async () => {
    await openPull('fork-owner');
    await fetch(`${api.origin}/repos/o/r/issues/1/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body: `<!-- ${previewCommentMarker} -->\nplanted` }),
    });
    writeDocument(JSON.stringify(buildComment()));
    const environment = writeEvent(buildEvent('fork-owner'));

    await service.run(createInputs(), environment);
    await service.run(createInputs(), environment);

    const comments = api.listComments('o', 'r', 1);
    expect(comments.map(({ user }) => user.login)).toEqual(['o', 'github-actions[bot]']);
    expect(comments[0]?.body).toBe(`<!-- ${previewCommentMarker} -->\nplanted`);
    expect(comments[1]?.body).toContain('feat: add accounts.list');
  });

  it('with preview_comment_author set, posts and updates that login’s comment and leaves github-actions[bot]’s alone', async () => {
    api.authenticateAs('pat', 'release-bot');
    await openPull('o');
    const botComment = `<!-- ${previewCommentMarker} -->\nthe bot's`;
    await fetch(`${api.origin}/repos/o/r/issues/1/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token' },
      body: JSON.stringify({ body: botComment }),
    });
    writeDocument(JSON.stringify(buildComment()));
    const environment = writeEvent(buildEvent('o'));
    const inputs = createInputs({ github_token: 'pat', preview_comment_author: 'release-bot' });

    expect(await service.run(inputs, environment)).toEqual({ diagnostics: [], error: null });
    await service.run(inputs, environment);

    const comments = api.listComments('o', 'r', 1);
    expect(comments.map(({ user }) => user.login)).toEqual(['github-actions[bot]', 'release-bot']);
    expect(comments[0]?.body).toBe(botComment);
    expect(comments[1]?.body).toContain('feat: add accounts.list');
  });

  it('refuses a run whose head repository names no owner, before any request', async () => {
    const run = buildEvent('o').workflow_run;
    writeDocument(JSON.stringify(buildComment()));

    const outcome = await service.run(
      createInputs(),
      writeEvent({ workflow_run: { ...run, head_repository: { full_name: 'o/r', owner: null } } }),
    );

    expect(outcome.error).toBeInstanceOf(PreviewCommentRefusedException);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('surfaces a document it cannot read, rather than noting that there is none', async () => {
    mkdirSync(join(root, previewCommentFileName));

    await expect(service.run(createInputs(), writeEvent(buildEvent('o')))).rejects.toThrow();
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('refuses two open pull requests from the same branch at the run’s head commit, with no write', async () => {
    await openPull('o');
    await fetch(`${api.origin}/repos/o/r/pulls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 't', head: `o:${headRef}`, base: 'release' }),
    });
    writeDocument(JSON.stringify(buildComment()));
    const setupCount = api.listRecordedRequests().length;

    const outcome = await service.run(createInputs(), writeEvent(buildEvent('o')));

    expect(outcome.error).toBeInstanceOf(PreviewCommentRefusedException);
    expect(listWriteRequests(setupCount)).toEqual([]);
  });

  it.each([
    ['an oversized document', (): string => ' '.repeat(previewDocumentMaxBytes + 1)],
    ['a document that is not JSON', (): string => '{"schemaVersion": 1,'],
    [
      'a document with a key outside the schema',
      (): string => JSON.stringify({ ...buildComment(), x: 1 }),
    ],
    [
      'a document of another schema version',
      (): string => JSON.stringify({ ...buildComment(), schemaVersion: 2 }),
    ],
    [
      'a document about another branch',
      (): string => JSON.stringify({ ...buildComment(), headRef: 'main' }),
    ],
  ])('refuses %s before any request', async (_name, createText) => {
    await openPull('o');
    const before = api.listRecordedRequests().length;
    writeDocument(createText());

    const outcome = await service.run(createInputs(), writeEvent(buildEvent('o')));

    expect(outcome.error).toBeInstanceOf(PreviewCommentRefusedException);
    expect(api.listRecordedRequests()).toHaveLength(before);
    expect(api.listComments('o', 'r', 1)).toEqual([]);
  });

  it('posts nothing without a document, and refuses a run no pull request started, before any request', async () => {
    const pushRun = { workflow_run: { ...buildEvent('o').workflow_run, event: 'push' } };

    const missing = await service.run(createInputs(), writeEvent(buildEvent('o')));
    writeDocument(JSON.stringify(buildComment()));
    const push = await service.run(createInputs(), writeEvent(pushRun));

    expect(missing).toEqual({
      diagnostics: [expect.objectContaining({ code: 'Action/PreviewCommentNotPosted' })],
      error: null,
    });
    expect(push.error).toBeInstanceOf(PreviewCommentRefusedException);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('raises one Action/InputNotUsed Note for every set input the comment mode does not use', async () => {
    const unused = honouredActionInputs
      .map(({ name }) => name)
      .filter(
        (name) =>
          ![
            'output_dir',
            'github_token',
            'preview_comment_author',
            'fail_on',
            'guess_config',
          ].includes(name),
      );
    const values = Object.fromEntries(
      unused.map((name) => [
        name,
        ['multiple_commit_messages', 'make_comment', 'push_config_branch'].includes(name)
          ? 'true'
          : 'set',
      ]),
    );
    await openPull('o');
    writeDocument(JSON.stringify(buildComment()));

    const outcome = await service.run(createInputs(values), writeEvent(buildEvent('o')));

    expect(outcome.diagnostics.map(({ message }) => message)).toEqual(
      unused.map(
        (name) => `\`${name}\` is set but comment mode does not use it, so it had no effect.`,
      ),
    );
    expect(outcome.error).toBeNull();
  });
});
