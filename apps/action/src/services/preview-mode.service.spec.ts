import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, CryptoRandom, EnvService, SystemClock } from '@stainlex/core';
import { FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import { CommitMessageService } from '@stainlex/release';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { renameModel } from '../../../../test/support/spec-edits.mjs';
import { createPreviewModeRunner } from '../action.module.js';
import {
  diffResultFileName,
  previewCommentFileName,
} from '../constants/preview-comment.constant.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import type { IPreviewComment } from '../interfaces/i-preview-comment.js';
import { previewCommentSchema } from '../schemas/preview-comment.schema.js';
import { ActionInputService } from './action-input.service.js';

/**
 * M6 task 587 on a fixture pull-request event: the acme spec and config repository with the model
 * rename of F41's golden scenario left in its working tree, its TypeScript SDK repository at the
 * target's output path, and GitHub's `pull_request` variables. The fixture set-up is the one
 * `test/e2e/m6-f41-breaking.e2e.spec.ts` uses to produce `diff-result.golden.json`, so the action's
 * `--breaking` document must equal it byte for byte (F41 acceptance 4).
 */

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const goldenPath = join(repositoryRoot, 'test/fixtures/breaking/diff-result.golden.json');

/** The identity and instant every fixture commit gets, so the baseline SHA the result prints is fixed. */
const fixedCommitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  GIT_CONFIG_NOSYSTEM: '1',
};

/**
 * Runs git in an isolated environment: the fixed identity and the few variables a child needs, never
 * an inherited `GIT_DIR` or a user's configuration.
 *
 * @param directory - where it runs.
 * @param args - the arguments after `git`.
 * @throws Error when git fails.
 */
function git(directory: string, args: readonly string[]): void {
  const outcome = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
    cwd: directory,
    env: new EnvService().resolveIsolatedEnvironment(fixedCommitEnvironment),
    encoding: 'utf8',
  });
  if (outcome.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${outcome.stderr}`);
  }
}

/**
 * Copies a fixture to a directory and commits it to `main`.
 *
 * @param fixture - the fixture, relative to the repository root.
 * @param directory - where the repository is made.
 */
function commitFixture(fixture: string, directory: string): void {
  cpSync(join(repositoryRoot, fixture), directory, { recursive: true });
  git(directory, ['init', '-b', 'main']);
  git(directory, ['add', '-A']);
  git(directory, ['commit', '-m', 'baseline']);
}

describe('the preview mode on a fixture pull request (M6 task 587)', () => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-587-preview-'));
  const specRepository = join(scratchRoot, 'spec');
  const previewDirectory = join(scratchRoot, 'preview');
  let diagnostics: readonly IDiagnostic[] = [];
  let comment: IPreviewComment;
  let commentText = '';

  beforeAll(async () => {
    commitFixture('test/fixtures/acme/m0', specRepository);
    // After the spec repository's commit, so the SDK repository stays untracked in it.
    commitFixture('test/fixtures/breaking/sdk-repo', join(specRepository, 'out/typescript'));
    const configPath = join(specRepository, 'stainlex.yml');
    writeFileSync(configPath, renameModel(readFileSync(configPath, 'utf8')));
    const inputs: IActionInputs = {
      values: new Map([['output_dir', previewDirectory]]),
      failOn: FailOnThreshold.error,
      guessConfig: false,
      multipleCommitMessages: null,
      makeComment: true,
      pushConfigBranch: false,
      ignoredInputs: [],
    };
    // The acme SDK installs with Yarn, which has no seeded offline store: no bash, so no install
    // reaches the network, and the TypeScript cell's failure must still be reported.
    vi.stubEnv('STAINLEX_TOOLCHAIN_BASH', join(scratchRoot, 'no-such-bash'));
    const runner = createPreviewModeRunner(
      createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() }),
      new ActionInputService(),
    );
    const outcome = await runner.run(inputs, {
      GITHUB_WORKSPACE: specRepository,
      GITHUB_BASE_REF: 'main',
      GITHUB_HEAD_REF: 'rename-account',
    });
    expect(outcome.error).toBeNull();
    diagnostics = outcome.diagnostics;
    commentText = readFileSync(join(previewDirectory, previewCommentFileName), 'utf8');
    comment = JSON.parse(commentText) as IPreviewComment;
  }, 300_000);

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it("f41-acceptance-4: the action's --breaking JSON equals the committed golden result byte for byte", () => {
    const actual = readFileSync(join(previewDirectory, diffResultFileName), 'utf8');

    expect(actual).toBe(readFileSync(goldenPath, 'utf8'));
  });

  it('writes preview-comment.json that validates against its schema, with F41 result embedded', () => {
    const validate = new Ajv({ strict: true }).compile(previewCommentSchema);

    expect(validate(comment), JSON.stringify(validate.errors)).toBe(true);
    expect(`${JSON.stringify(comment.breaking, null, 2)}\n`).toBe(readFileSync(goldenPath, 'utf8'));
    expect(comment.base).toBe('main');
    expect(comment.headRef).toBe('rename-account');
    expect(commentText.endsWith('}\n')).toBe(true);
  });

  it('writes one editable commit-message block per target, the deterministic message of 574', () => {
    expect(comment.commitMessage).toBeNull();
    expect(comment.targets.map(({ target }) => target)).toEqual(['typescript']);
    expect(comment.targets[0]?.commitMessage).toBe(
      new CommitMessageService().writeMessage(comment.breaking.modelDiff, []),
    );
  });

  it('reports a TypeScript artefact that cannot be packed, never silently', () => {
    const packFailures = diagnostics.filter(
      ({ code, target }) => target === 'typescript' && !code.startsWith('Breaking/'),
    );

    expect(comment.targets[0]?.artefact).toBeNull();
    expect(packFailures.map(({ code }) => code)).toEqual(['Toolchain/NotFound']);
    expect(packFailures[0]?.message).toContain('STAINLEX_TOOLCHAIN_BASH');
  });

  it("returns the diff's unacknowledged breaks for fail_on to judge", () => {
    expect(diagnostics.filter(({ code }) => code.startsWith('Breaking/'))).toEqual(
      comment.breaking.diagnostics,
    );
  });
});
