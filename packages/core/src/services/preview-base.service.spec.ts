import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createDiagnosticsModule, FailOnThreshold } from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { childProcessKillGraceMs } from '../constants/child-process-kill-grace.constant.js';
import { PreviewBaseNotFoundException } from '../exceptions/preview-base-not-found.exception.js';
import type { IPreviewRequest } from '../interfaces/i-preview-request.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PreviewBaseService } from './preview-base.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** A repository a spec made: where it is and the commit `trunk` is at. */
interface IPreparedRepository {
  directory: string;
  trunk: string;
}

/**
 * `PreviewBaseService` on real git repositories made from the acme fixture: the base a preview
 * compares with when `--base` is not given. It starts git, so the file is a `unit-process` spec.
 */
describe('PreviewBaseService', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-preview-base-'));
  const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
  const { yamlSourceService } = createSourcePositionsModule();
  const service = new PreviewBaseService({
    git: new GitRepositoryService(childProcessService, 'git'),
    configModule: createConfigModule(yamlSourceService),
    diagnosticsModule: createDiagnosticsModule(),
  });
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Runs git in a directory, without the environment a git hook exports.
   *
   * @param directory - where it runs.
   * @param args - the arguments.
   * @returns what git printed.
   */
  function git(directory: string, args: readonly string[]): string {
    const environment = Object.fromEntries(
      Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const result = spawnSync(
      'git',
      ['-c', 'user.email=a@b.c', '-c', 'user.name=n', '-c', 'core.autocrlf=false', ...args],
      { cwd: directory, env: environment, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
    return result.stdout.trim();
  }

  /**
   * Makes a repository whose `trunk` holds the acme fixture, with a `feature` branch one commit on.
   *
   * @param releaseBranch - the `publish.release.branch` the config sets, or `null` for none.
   * @returns the repository's directory and the commit `trunk` is at.
   */
  function prepareRepository(releaseBranch: string | null): IPreparedRepository {
    counter += 1;
    const directory = join(temporaryRoot, `repository-${String(counter)}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    if (releaseBranch !== null) {
      const configPath = join(directory, 'stainlex.yml');
      writeFileSync(
        configPath,
        replaceOnce(
          readFileSync(configPath, 'utf8'),
          'typescript: { package_name: acme }',
          `typescript: { package_name: acme, publish: { release: { branch: ${releaseBranch} } } }`,
        ),
      );
    }
    git(directory, ['init', '-b', 'trunk']);
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'base']);
    const trunk = git(directory, ['rev-parse', 'HEAD']);
    git(directory, ['switch', '-c', 'feature']);
    writeFileSync(join(directory, 'later.txt'), 'later');
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'later']);
    return { directory, trunk };
  }

  /**
   * A preview request with no base.
   *
   * @param directory - where stainlex was run.
   */
  function toRequest(directory: string): IPreviewRequest {
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      base: null,
    };
  }

  /**
   * Resolves a base that must be refused.
   *
   * @returns the refusal.
   */
  async function resolveRefusal(directory: string): Promise<PreviewBaseNotFoundException> {
    try {
      await service.resolveBase(toRequest(directory));
    } catch (error) {
      if (error instanceof PreviewBaseNotFoundException) {
        return error;
      }
      throw error;
    }
    throw new Error('The base was resolved, but a refusal was expected.');
  }

  it("uses the config's publish.release.branch first, even when origin/HEAD names another", async () => {
    const { directory, trunk } = prepareRepository('trunk');
    git(directory, ['update-ref', 'refs/remotes/origin/other', 'HEAD']);
    git(directory, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/other']);

    expect(await service.resolveBase(toRequest(directory))).toBe(trunk);
  });

  it('falls back to origin/HEAD when the config sets no release branch', async () => {
    const { directory, trunk } = prepareRepository(null);
    git(directory, ['update-ref', 'refs/remotes/origin/trunk', trunk]);
    git(directory, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);

    expect(await service.resolveBase(toRequest(directory))).toBe(trunk);
  });

  it('refuses, naming --base, when the config sets none and there is no origin/HEAD', async () => {
    const refusal = await resolveRefusal(prepareRepository(null).directory);

    expect(refusal.exitCode).toBe(2);
    expect(refusal.revision).toBe('origin/HEAD');
    expect(refusal.message).toContain('--base <rev>');
  });

  it('refuses, naming the config key and --base, when the configured branch is missing, without trying origin/HEAD', async () => {
    const { directory, trunk } = prepareRepository('gone');
    git(directory, ['update-ref', 'refs/remotes/origin/trunk', trunk]);
    git(directory, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);

    const refusal = await resolveRefusal(directory);

    expect(refusal.revision).toBe('gone');
    expect(refusal.message).toContain('targets.typescript.publish.release.branch');
    expect(refusal.message).toContain('--base <rev>');
  });

  it('refuses when the configured branch shares no history with HEAD', async () => {
    const { directory } = prepareRepository('unrelated');
    git(directory, ['switch', '--orphan', 'unrelated']);
    git(directory, ['commit', '--allow-empty', '-m', 'unrelated']);
    git(directory, ['switch', 'feature']);

    expect((await resolveRefusal(directory)).revision).toBe('unrelated');
  });

  it('reads targets.go.publish.release.branch too, after typescript and python (M6-H)', async () => {
    const { directory } = prepareRepository(null);
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme }\n  go: { skip: true, publish: { release: { branch: gone } } }',
      ),
    );

    const refusal = await resolveRefusal(directory);

    expect(refusal.revision).toBe('gone');
    expect(refusal.message).toContain('targets.go.publish.release.branch');
  });
});
