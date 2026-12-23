import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { TypeScriptWriter } from '@stainlex/target-typescript';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { EnvService } from './env.service.js';
import { IntegratedTreeCheckService } from './integrated-tree-check.service.js';

/** The acme M0 fixture, whose workspace file sends TypeScript to `out/typescript`. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** A build that runs `tsc` and integrates through git: well within five minutes. */
const integrateTimeoutMs = 300_000;

/** A refusal of the acme `accounts.retrieve` method (not `create`, which the README example calls), as a target writer raises one. */
const retrieveMethodShape: IUnwritableShape = {
  kind: UnwritableShapeKind.httpMethod,
  specPointer: '/paths/~1accounts~1{account_id}/get',
  configKeyPath: null,
  owner: 'F21 (M1b)',
  description: 'method accounts.retrieve: a test refusal',
  userPhrase: 'test methods are not supported',
};

/**
 * `build --integrate --skip-unsupported` (task 1313, review M4): the integrated tree check is bound
 * to the model the target writes, with its skips, not the SDK model as the spec gives it. The
 * TypeScript output path is a local clone of a local bare repository; the build runs `tsc`, so the
 * file is a `unit-process` spec.
 */
describe('build --integrate --skip-unsupported', () => {
  let root: string;
  let workspace: string;

  /** Runs git in a directory, isolated from any `GIT_*` variable a hook exported. */
  function git(cwd: string, args: readonly string[]): void {
    const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd,
      encoding: 'utf8',
      env: new EnvService().resolveIsolatedEnvironment({
        GIT_AUTHOR_NAME: 'spec',
        GIT_AUTHOR_EMAIL: 'spec@example.invalid',
        GIT_COMMITTER_NAME: 'spec',
        GIT_COMMITTER_EMAIL: 'spec@example.invalid',
      }),
    });
    expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-integrate-skip-spec-'));
    workspace = join(root, 'workspace');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
      ),
    );
    const remote = join(root, 'remotes', 'acme', 'acme-sdk.git');
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    const clone = join(workspace, 'out', 'typescript');
    mkdirSync(clone, { recursive: true });
    git(clone, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(clone, 'README.md'), '# acme\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'first']);
    git(clone, ['branch', 'generated']);
    writeFileSync(join(clone, 'custom.ts'), 'export const custom = 1;\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'custom code']);
    git(clone, ['branch', 'next']);
    git(clone, ['remote', 'add', 'origin', remote]);
    git(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'checks the integrated tree against the model with the skips written in',
    async () => {
      // The acme fixture's own inspection has no shape and no finding, so the stub stands in for it.
      vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockImplementation((model: ISdkModel) => {
        const retrieve = model.resources[0]?.methods.find(({ name }) => name === 'retrieve');
        const isWritten =
          retrieve !== undefined && !retrieve.excludedTargets.includes('typescript');
        return { shapes: isWritten ? [retrieveMethodShape] : [], warnings: [] };
      });
      const bindModel = vi.spyOn(IntegratedTreeCheckService.prototype, 'bindModel');
      const core = createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      });

      const outcome = await core.build({
        ...createAcmeBuildRequest(workspace),
        isIntegrating: true,
        isSkippingUnsupported: true,
      });

      expect(outcome).toMatchObject({
        isFailing: false,
        error: null,
        writtenTargets: [{ target: 'typescript', committedBranch: 'generated' }],
      });
      expect(outcome.skippedMembers?.map(({ name }) => name)).toEqual(['accounts.retrieve']);
      expect(bindModel).toHaveBeenCalled();
      expect(
        bindModel.mock.calls.map(
          ([model]) =>
            model.resources[0]?.methods.find(({ name }) => name === 'retrieve')?.excludedTargets,
        ),
      ).toEqual(bindModel.mock.calls.map(() => ['typescript']));
    },
    integrateTimeoutMs,
  );
});
