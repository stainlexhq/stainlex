import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { useSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { buildTreeManifest } from '../../../../test/support/tree-manifest.mjs';
import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** Each run writes whole SDKs and checks them, several times, on a machine other lanes load. */
const proofTimeoutMs = 900_000;

/** Runs git in a scratch project and returns what it prints. */
function git(directory: string, ...args: readonly string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=stainlex',
      '-c',
      'user.email=stainlex@example.invalid',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd: directory, encoding: 'utf8' },
  );
}

function requestFor(directory: string): IBuildRequest {
  return {
    startDirectory: directory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.never,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
  };
}

describe('a Stainless project builds the same SDK before and after its import (task 1529)', () => {
  const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-import-compare-'));
  let core: IStainlexCore;
  useSeededCheckEnvironment();

  beforeAll(() => {
    core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** A committed copy of a Stainless fixture. */
  function commitProject(fixture: string): string {
    const directory = mkdtempSync(join(scratchDirectory, 'project-'));
    cpSync(join(repositoryRoot, fixture), directory, { recursive: true });
    git(directory, 'init', '--quiet', '--initial-branch=main');
    git(directory, 'add', '-A');
    git(directory, 'commit', '--quiet', '-m', 'Stainless project');
    return directory;
  }

  /** Runs `init`, which imports the project. */
  function importProject(directory: string): Promise<IInitOutcome> {
    return core.init({
      ...requestFor(directory),
      org: null,
      from: null,
      apiName: null,
      isDirtyAllowed: false,
    });
  }

  /**
   * Builds into a scratch root, and returns each written target with the manifest of its files.
   *
   * @remarks
   * `config_hash` in `.stats.yml` is left out: it is the hash of the config's bytes, and the import
   * changes one of its comments. It is the one line that may differ.
   */
  async function buildTargets(
    request: IBuildRequest,
  ): Promise<ReadonlyArray<[string, ReturnType<typeof buildTreeManifest>]>> {
    const scratchOutputRoot = mkdtempSync(join(scratchDirectory, 'output-'));
    const outcome = await core.build({ ...request, scratchOutputRoot });
    return outcome.writtenTargets.map(({ target }) => {
      const statsPath = join(scratchOutputRoot, target, '.stats.yml');
      const stats = readFileSync(statsPath, 'utf8');
      writeFileSync(statsPath, stats.replace(/^config_hash: [0-9a-f]{32}$/mu, 'config_hash:'));
      return [target, buildTreeManifest(join(scratchOutputRoot, target))];
    });
  }

  it.each([
    // The spec and the config are named by the Stainless workspace file, which the import moves.
    ['packages/conformance/fixtures/pagination', 'openapi.yml', ['typescript']],
    // `targets.node`, which the import renames.
    ['test/fixtures/openapi/honcho', 'openapi.json', ['typescript', 'python']],
    // One config for all three languages.
    ['test/fixtures/openapi/spotify', 'openapi.yml', ['typescript', 'python', 'go']],
  ])(
    '%s',
    async (fixture, specFile, targets) => {
      const directory = commitProject(fixture);
      const specOverrides = [specFile];
      const before = await buildTargets({
        ...requestFor(directory),
        configOverride: 'stainless.yml',
        specOverrides,
      });

      const imported = await importProject(directory);
      const after = await buildTargets({ ...requestFor(directory), specOverrides });

      expect(imported.import?.isSourceRetired).toBe(true);
      expect(before.map(([target]) => target)).toEqual(targets);
      expect(after).toEqual(before);

      const statusBefore = git(directory, 'status', '--porcelain');
      const configBefore = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
      const again = await importProject(directory);
      expect(again.existingConfigPath).toBe('stainlex.yml');
      expect(git(directory, 'status', '--porcelain')).toBe(statusBefore);
      expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toBe(configBefore);
    },
    proofTimeoutMs,
  );

  it(
    'diff --breaking across the commit that moves the files reports nothing',
    async () => {
      const directory = commitProject('packages/conformance/fixtures/basic');
      await importProject(directory);
      git(directory, 'add', '-A');
      git(directory, 'commit', '--quiet', '-m', 'chore: move to stainlex.yml');

      const outcome = await core.diff({
        ...requestFor(directory),
        failOn: FailOnThreshold.error,
        base: 'HEAD~1',
        head: null,
        isBreaking: true,
        sdkRepository: null,
      });

      expect(outcome.targets.map(({ target }) => target)).toEqual(['typescript']);
      expect(outcome.targets.flatMap(({ changes }) => changes)).toEqual([]);
      expect(outcome.diagnostics).toEqual([]);
      expect(outcome.isFailing).toBe(false);
    },
    proofTimeoutMs,
  );
});
