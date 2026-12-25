import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import {
  createCheckerVenv,
  linkSdkIntoVenv,
  readPinnedPythonMinor,
  resolvePyrightCommand,
  runPyright,
} from './python-typecheck-support.js';
import { createTestPythonModule } from '../../packages/targets/python/src/services/python-fixture.spec-support.js';
import { buildFixtureModel } from '../../packages/targets/python/test/fixture-model.js';
import { writeFiles } from '../../packages/targets/python/test/python-process.js';
import { requirePythonWheelhouse } from '../../tools/seed-python-wheelhouse.mjs';

/**
 * A per-endpoint-security edition with no security scheme (gate 1373 failure A): the runtime keeps no
 * `security` request option, so no method may pass `security=`, and the written SDK passes pyright
 * strict (F22 acceptance 5, F9).
 */

/** The `m18-breaking-parity` fixture: edition 2026-05-06 (per-endpoint security), no security scheme. */
const fixtureDirectory = join(repositoryRoot, 'test', 'fixtures', 'breaking-parity');

/** Writing one SDK, a checker venv and one pyright run. */
const suiteTimeoutMs = 600_000;

/** Where a pyright error in `noxfile.py` names its file: `<sdk>\\noxfile.py: <rule>: …`. */
const noxfilePyrightPattern = /[\\/]noxfile\.py: /u;

const scratchRoot = resolveSuiteScratchRoot('m18-python-security-option');

describe('a per-endpoint-security client without schemes passes no security= (gate 1373 A)', () => {
  const sdkDirectory = join(scratchRoot, 'sdk');
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    const model = await buildFixtureModel(fixtureDirectory, ['python']);
    expect(model.client.isPerEndpointSecurity).toBe(true);
    expect(model.client.securitySchemes).toEqual([]);
    files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-spec',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    writeFiles(sdkDirectory, files);
  }, suiteTimeoutMs);

  it('writes no security= in any resource method', () => {
    const resources = files.filter(({ path }) => path.includes('/resources/'));

    expect(resources.length).toBeGreaterThan(0);
    expect(
      resources.filter(({ content }) => content.includes('security=')).map(({ path }) => path),
    ).toEqual([]);
  });

  it(
    'passes pyright strict',
    async () => {
      requirePythonWheelhouse(repositoryRoot);
      const python = await createCheckerVenv(scratchRoot, readPinnedPythonMinor(sdkDirectory));
      await linkSdkIntoVenv(python, sdkDirectory);
      const errors = await runPyright(resolvePyrightCommand(), python, sdkDirectory);

      expect(errors.filter((line) => !noxfilePyrightPattern.test(line))).toEqual([]);
    },
    suiteTimeoutMs,
  );
});
