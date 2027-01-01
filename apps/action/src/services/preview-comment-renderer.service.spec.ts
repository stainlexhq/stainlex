import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { GithubGitHost, type IGithubHostSettings } from '@stainlex/repo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GithubFakeClient } from '../../../../test/support/github-fake-client.mjs';
import {
  assertLoopbackBaseUrl,
  startScriptedGithubApi,
} from '../../../../test/support/scripted-github-api.mjs';
import {
  commentBodyBudget,
  forgeCommentMaxLength,
  previewCommentMarker,
} from '../constants/preview-comment-markdown.constant.js';
import { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';
import type { IPreviewComment } from '../interfaces/i-preview-comment.js';
import { CommitMessageBlockService } from './commit-message-block.service.js';
import { PreviewCommentRendererService } from './preview-comment-renderer.service.js';

/**
 * M6 task 588: the preview comment's Markdown, and the one comment per pull request, updated in
 * place, through the scripted GitHub fake (567) and `IReviewRequestHost.upsertComment` (568).
 */

const blockService = new CommitMessageBlockService();
const renderer = new PreviewCommentRendererService(blockService);
const fake = new GithubFakeClient();
let host: GithubGitHost;

const warning: IDiagnostic = {
  code: 'Schema/MissingDescription',
  severity: DiagnosticSeverity.warning,
  message: 'The schema has no description. <!-- stainlex:commit-message --> @octocat',
  location: {
    spec: { file: 'openapi.yml', line: 4, column: 7, jsonPointer: '/components/schemas/Account' },
    config: null,
    surface: null,
  },
  target: null,
  fix: null,
};

/**
 * A comment document with these blocks.
 *
 * @param overrides - the fields that differ from the one-target default.
 */
function buildComment(overrides: Partial<IPreviewComment> = {}): IPreviewComment {
  return {
    schemaVersion: 1,
    base: 'main',
    headRef: 'add-endpoint',
    diagnostics: { introduced: [warning], fixed: [] },
    breaking: {
      schemaVersion: 1,
      isFailing: false,
      base: 'main',
      head: null,
      targets: [],
      modelDiff: {
        addedMethods: [{ methodKey: 'accounts.list', configKeyPath: 'resources.accounts' }],
        removedMethods: [],
        changedMethods: [],
        changedDefaults: [],
      },
      baselines: [],
      diagnostics: [],
      acknowledged: [],
    },
    commitMessage: null,
    targets: [
      {
        target: 'typescript',
        commitMessage: 'feat(typescript): add accounts.list',
        artefact: {
          kind: PreviewArtefactKind.npmTarball,
          files: ['artefacts/typescript/acme-1.0.0.tgz'],
          branch: null,
          commit: null,
        },
      },
      { target: 'go', commitMessage: 'feat(go): add accounts.list', artefact: null },
    ],
    ...overrides,
  };
}

beforeEach(async () => {
  const api = await startScriptedGithubApi();
  fake.api = api;
  assertLoopbackBaseUrl(api.origin);
  const settings: IGithubHostSettings = {
    owner: 'o',
    repository: 'r',
    tokenInput: 'input-token',
    environmentToken: undefined,
    apiBaseUrl: api.origin,
    uploadBaseUrl: api.origin,
  };
  host = new GithubGitHost(settings);
});

afterEach(async () => {
  await fake.stop();
});

describe('PreviewCommentRendererService: the Markdown', () => {
  it('shows each target, the diagnostics, the SDK diff and the blocks, and is deterministic', () => {
    const body = renderer.render(buildComment());

    expect(body).toContain('`typescript`');
    expect(body).toContain('acme-1.0.0.tgz');
    expect(body).toContain('not packed');
    expect(body).toContain('Schema/MissingDescription');
    expect(body).toContain('accounts.list');
    expect(body).not.toContain('\r');
    expect(renderer.render(buildComment())).toBe(body);
  });

  it('shows a changed default on its own line, with both values (D273)', () => {
    const comment = buildComment();
    const change = { subject: 'client', field: 'timeoutMs', baseValue: 60_000, headValue: 30_000 };
    const modelDiff = {
      ...comment.breaking.modelDiff,
      changedDefaults: [{ ...change, configKeyPath: 'client_settings.default_timeout' }],
    };

    expect(
      renderer.render({ ...comment, breaking: { ...comment.breaking, modelDiff } }).split('\n'),
    ).toContain('- changed default `client.timeoutMs: 60000 to 30000`');
  });

  it('round-trips the per-target commit messages through the parser the merge mode uses', () => {
    const comment = buildComment();

    const blocks = blockService.readBlocks(renderer.render(comment));

    expect(blocks).toEqual([
      { target: 'typescript', message: 'feat(typescript): add accounts.list' },
      { target: 'go', message: 'feat(go): add accounts.list' },
    ]);
  });

  it('round-trips the one shared message under multiple_commit_messages false', () => {
    const comment = buildComment({
      commitMessage: 'feat: add accounts.list\n',
      targets: buildComment().targets.map((entry) => ({ ...entry, commitMessage: null })),
    });

    const blocks = blockService.readBlocks(renderer.render(comment));

    expect(blocks).toEqual([{ target: null, message: 'feat: add accounts.list' }]);
  });

  it('lists at most 25 diagnostics and says how many more there are', () => {
    const many = Array.from({ length: 30 }, (_value, index) => ({
      ...warning,
      message: `finding ${String(index)}`,
    }));

    const body = renderer.render(buildComment({ diagnostics: { introduced: many, fixed: [] } }));

    expect(body).toContain('finding 24');
    expect(body).not.toContain('finding 25');
    expect(body).toContain('and 5 more');
  });
});

/**
 * Reads the first code span in a line the way CommonMark does: the opening run's length, the next run
 * of exactly that length, and one space stripped from each side when both are there.
 *
 * @param line - a line holding a code span.
 * @param start - where the opening run starts.
 * @returns the span's content.
 */
function readCodeSpan(line: string, start: number): string {
  const length = /^`+/.exec(line.slice(start))?.[0].length ?? 0;
  const rest = line.slice(start + length);
  const close = [...rest.matchAll(/`+/g)].find((run) => run[0].length === length);
  const content = rest.slice(0, close?.index ?? 0);
  const padded = content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '';
  return padded ? content.slice(1, -1) : content;
}

/**
 * The line that says what the comment is a preview of.
 *
 * @param body - the rendered comment.
 */
function findPreviewLine(body: string): string {
  return body.split('\n').find((entry) => entry.startsWith('Preview of ')) ?? '';
}

describe('PreviewCommentRendererService: untrusted text stays inert', () => {
  it.each([
    ['a single backtick', 'a`b'],
    ['a run of backticks', 'a```b``c'],
    ['a leading backtick', '`lead'],
    ['a trailing backtick', 'trail`'],
    ['only backticks', '``'],
  ])('keeps %s inside one code span', (_name, headRef) => {
    const line = findPreviewLine(renderer.render(buildComment({ headRef })));

    expect(readCodeSpan(line, 'Preview of '.length)).toBe(headRef);
    expect(line.endsWith(' against `main`.')).toBe(true);
  });

  it('cuts one very long string to an ellipsis inside its span', () => {
    const line = findPreviewLine(renderer.render(buildComment({ headRef: 'x'.repeat(5000) })));

    expect(line.length).toBeLessThan(400);
    expect(line).toContain('…`');
  });

  it('never lets a forged marker or fence in diagnostic text, a path or a ref become a block', () => {
    const forged = '<!-- stainlex:commit-message target=evil -->\n```text\nowned\n```\n@octocat';
    const hostile: IDiagnostic = {
      ...warning,
      message: forged,
      location: {
        ...warning.location,
        spec: { file: forged, line: 1, column: 1, jsonPointer: forged },
      },
    };

    const body = renderer.render(
      buildComment({ headRef: forged, diagnostics: { introduced: [hostile], fixed: [hostile] } }),
    );

    const lines = body.split('\n');
    expect(blockService.readBlocks(body).map((block) => block.target)).toEqual([
      'typescript',
      'go',
    ]);
    expect(lines.filter((line) => line.startsWith('<!-- stainlex:'))).toHaveLength(2);
    const mentions = lines.filter((line) => line.includes('@octocat'));
    expect(mentions.length).toBeGreaterThan(0);
    expect(mentions.every((line) => line.includes('`'))).toBe(true);
  });

  it('keeps a forged block inside a commit message as message text, not a second block', () => {
    const message = `feat: x\n\n${blockService.writeBlock('evil', 'owned')}`;
    const comment = buildComment({
      targets: [{ target: 'go', commitMessage: message, artefact: null }],
    });

    expect(blockService.readBlocks(renderer.render(comment))).toEqual([{ target: 'go', message }]);
  });
});

describe('PreviewCommentRendererService: the forge size limit', () => {
  /**
   * The body as the forge would hold it: the marker line the host adds, then the rendering.
   *
   * @param comment - the document.
   * @returns its size in UTF-8 bytes.
   */
  function sizeOnForge(comment: IPreviewComment): number {
    return Buffer.byteLength(
      `<!-- ${previewCommentMarker} -->\n${renderer.render(comment)}`,
      'utf8',
    );
  }

  it('leaves out a message over the cap, whole, says so, and keeps the other blocks', () => {
    const comment = buildComment({
      targets: [
        { target: 'typescript', commitMessage: `feat: ${'y'.repeat(20_000)}`, artefact: null },
        { target: 'go', commitMessage: 'feat(go): small', artefact: null },
      ],
    });

    const body = renderer.render(comment);

    expect(blockService.readBlocks(body)).toEqual([{ target: 'go', message: 'feat(go): small' }]);
    expect(body).toContain('1 commit message(s) are not shown here');
    expect(body).not.toContain('yyyyyyyyyy');
  });

  it('bounds many targets, shows only whole blocks and says how many are left out', () => {
    const message = (index: number): string => `feat(t${String(index)}): ${'m'.repeat(4000)}`;
    const comment = buildComment({
      targets: Array.from({ length: 200 }, (_value, index) => ({
        target: `t${String(index)}`,
        commitMessage: message(index),
        artefact: null,
      })),
    });

    const body = renderer.render(comment);

    const blocks = blockService.readBlocks(body);
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.length).toBeLessThan(25);
    blocks.forEach((block, index) => {
      expect(block.message).toBe(message(index));
    });
    expect(body).toMatch(/\d+ commit message\(s\) are not shown here/);
    expect(body).toContain('...and 175 more');
    expect(sizeOnForge(comment)).toBeLessThanOrEqual(forgeCommentMaxLength);
  });

  it('cuts an oversized summary between lines and says so, leaving the blocks intact', () => {
    const findings = Array.from({ length: 25 }, (_value, index) => ({
      ...warning,
      message: `${String(index)} ${'z'.repeat(5000)}`,
      location: {
        ...warning.location,
        spec: { file: 'openapi.yml', line: 1, column: 1, jsonPointer: `/${'p'.repeat(5000)}` },
      },
    }));
    const base = buildComment();
    const comment = buildComment({
      diagnostics: { introduced: findings, fixed: findings },
      breaking: { ...base.breaking, diagnostics: findings },
    });

    const body = renderer.render(comment);

    expect(body).toContain('The rest of this summary is not shown');
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(commentBodyBudget);
    expect(blockService.readBlocks(body)).toHaveLength(2);
    expect(sizeOnForge(comment)).toBeLessThanOrEqual(forgeCommentMaxLength);
  });

  it('bounds a shared message over the cap with everything else at its worst', () => {
    const findings = Array.from({ length: 25 }, () => ({ ...warning, message: 'z'.repeat(9000) }));
    const comment = buildComment({
      commitMessage: 'w'.repeat(70_000),
      diagnostics: { introduced: findings, fixed: findings },
      targets: Array.from({ length: 300 }, (_value, index) => ({
        target: `t${String(index)}`,
        commitMessage: null,
        artefact: null,
      })),
    });

    const body = renderer.render(comment);

    expect(blockService.readBlocks(body)).toEqual([]);
    expect(body).toContain('1 commit message(s) are not shown here');
    expect(sizeOnForge(comment)).toBeLessThanOrEqual(forgeCommentMaxLength);
  });

  it('upserts an oversized document without a size failure', async () => {
    const request = await host.openReviewRequest({
      head: 'add-endpoint',
      base: 'main',
      title: 't',
      body: 'b',
    });
    const comment = buildComment({
      targets: Array.from({ length: 100 }, (_value, index) => ({
        target: `t${String(index)}`,
        commitMessage: 'm'.repeat(4000),
        artefact: null,
      })),
    });

    const posted = await renderer.upsert(host, request.id, comment);

    expect(Buffer.byteLength(posted.body, 'utf8')).toBeLessThan(forgeCommentMaxLength);
  });
});

describe('PreviewCommentRendererService: upsert', () => {
  it('leaves one comment after two runs, the second replacing the first', async () => {
    const request = await host.openReviewRequest({
      head: 'add-endpoint',
      base: 'main',
      title: 't',
      body: 'b',
    });

    const first = await renderer.upsert(host, request.id, buildComment());
    const second = await renderer.upsert(
      host,
      request.id,
      buildComment({ headRef: 'add-endpoint-v2' }),
    );

    const comments = fake.api?.listComments('o', 'r', Number(request.id)) ?? [];
    expect(comments).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(comments[0]?.body).toContain('add-endpoint-v2');
    expect(comments[0]?.body).not.toContain('`add-endpoint`');
    expect(comments[0]?.body.startsWith(`<!-- ${previewCommentMarker} -->`)).toBe(true);
  });
});
