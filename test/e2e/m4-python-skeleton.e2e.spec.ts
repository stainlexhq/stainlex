import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  createStainlexCore,
  CryptoRandom,
  type IConformanceReport,
  type IStainlexCore,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  listFiles,
  repositoryRoot,
  resolveSuiteScratchRoot,
  testTimeoutMs,
} from './e2e-support.js';
import { toCacheConformanceDirectories } from '../../apps/cli/src/constants/conformance-directories.constant.js';
import { scenariosDirectory } from '../../packages/conformance/src/index.js';
import {
  describePrereleaseInterpreter,
  PYTHON_VERSION,
  requirePythonWheelhouse,
} from '../../tools/seed-python-wheelhouse.mjs';

/**
 * M4 task 325, end to end: the Python walking skeleton passes conformance scenario
 * `client/f10-acceptance-1` (both halves) through its own Python driver, offline.
 *
 * @remarks
 * - The skeleton refuses most of `packages/conformance/fixtures/client-core` (environments,
 *   idempotency, header options, other methods), so the run uses its reduction,
 *   `test/fixtures/target-python/client-core`: what the scenario exercises, under the fixture name the
 *   scenario names, {@link scenarioFixtureName} since gate 425's fixture split. It and the two scenario files are copied into this suite's scratch directory and
 *   given to the core as its conformance directories, so the package's own fixtures, and the
 *   TypeScript run over them, are untouched.
 * - The driver's Python is the fixture's own uv venv, which the driver's prepare commands create on
 *   the seeded {@link PYTHON_VERSION} interpreter (`.cache/uv-python`) and install the SDK into,
 *   offline from the seeded wheelhouse (M5 task 424). Each half runs on the sync and the async
 *   client, so each result id ends `@default/sync` or `@default/async`.
 * - A machine without a seeded wheelhouse fails here, naming `pnpm seed:python`; one without uv
 *   fails with `Toolchain/NotFound`, never a raw spawn error. The wheelhouse needs `hatchling` and
 *   the cp314 wheels (task 404).
 */

/** The fixture the two scenarios name. */
const scenarioFixtureName = 'client-core-static';

/** The scenarios this suite runs: the two halves of F10 acceptance 1. */
const scenarioFileNames: readonly string[] = ['f10-acceptance-1-a.yml', 'f10-acceptance-1-b.yml'];

/** Why this suite cannot run: Pydantic v2 on a prerelease seeded interpreter; otherwise `null`. */
const prereleaseReason = describePrereleaseInterpreter(repositoryRoot, PYTHON_VERSION);

/** The title of the conformance case, carrying the skip reason when there is one. */
const allPassTitle =
  prereleaseReason === null
    ? 'runs both halves on both clients, and all pass'
    : `runs both halves on both clients, and all pass (skipped: ${prereleaseReason})`;

const scratchRoot = resolveSuiteScratchRoot('m4-python-skeleton');

/** Where the SDKs are built: the CLI's layout under this suite's scratch as its cache (release 0.1, D-6). */
const { builtFixturesDirectory } = toCacheConformanceDirectories(scratchRoot);

/**
 * Lays out the conformance directories: the two scenarios and the reduced fixture.
 *
 * @returns the scenarios, fixtures and built fixtures directories.
 */
function layOutConformanceDirectories(): Record<
  'scenariosDirectory' | 'fixturesDirectory' | 'builtFixturesDirectory',
  string
> {
  const conformanceRoot = join(scratchRoot, 'conformance');
  const scenarioRowDirectory = join(conformanceRoot, 'scenarios', 'client');
  mkdirSync(scenarioRowDirectory, { recursive: true });
  for (const fileName of scenarioFileNames) {
    cpSync(join(scenariosDirectory, 'client', fileName), join(scenarioRowDirectory, fileName));
  }
  cpSync(
    join(repositoryRoot, 'test', 'fixtures', 'target-python', 'client-core'),
    join(conformanceRoot, 'fixtures', scenarioFixtureName),
    { recursive: true },
  );
  return {
    scenariosDirectory: join(conformanceRoot, 'scenarios'),
    fixturesDirectory: join(conformanceRoot, 'fixtures'),
    builtFixturesDirectory,
  };
}

describe('M4 Python walking skeleton: client/f10-acceptance-1 through the Python driver', () => {
  let core: IStainlexCore;
  let report: IConformanceReport;

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    requirePythonWheelhouse(repositoryRoot);
    const conformanceDirectories = layOutConformanceDirectories();
    core = createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
      conformanceDirectories,
    });
    report = await core.runConformance({
      target: 'python',
      scenarioPatterns: ['client/f10-acceptance-1-*'],
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });
  }, testTimeoutMs);

  afterAll(async () => {
    await core.stop();
  });

  it.skipIf(prereleaseReason !== null)(allPassTitle, () => {
    expect(report.results.map(({ id }) => id)).toEqual([
      'f10-acceptance-1-a@default/sync',
      'f10-acceptance-1-a@default/async',
      'f10-acceptance-1-b@default/sync',
      'f10-acceptance-1-b@default/async',
    ]);
    for (const result of report.results) {
      expect(result.outcome, JSON.stringify(result)).toBe(ScenarioOutcomeKind.pass);
    }
    expect(report.isFailing).toBe(false);
  });

  it('builds the skeleton SDK beside its Python driver', () => {
    const fixtureRoot = join(builtFixturesDirectory, 'python-default', scenarioFixtureName);
    expect(readdirSync(join(fixtureRoot, 'sdk', 'src', 'acme')).sort()).toContain('_client.py');
    expect(readdirSync(join(fixtureRoot, 'conformance')).sort()).toEqual([
      'driver.py',
      'driver_async.py',
      'driver_support.py',
      'driver_sync.py',
      'name-map.json',
    ]);
  });

  it("writes no TypeScript text: Python's README and api.md and the language-neutral artefacts beside the Python source", () => {
    const sdkRoot = join(builtFixturesDirectory, 'python-default', scenarioFixtureName, 'sdk');
    const paths = listFiles(sdkRoot);
    expect(paths.filter((path) => !path.startsWith('src/'))).toEqual([
      '.github/workflows/ci.yml',
      '.python-version',
      // The surface positions sidecar `breaking` reads (M18 task 1360, F41).
      '.stainlex/surface-positions.json',
      '.stats.yml',
      'Brewfile',
      // The repository files (M18 task 1349, F34).
      'CONTRIBUTING.md',
      'LICENSE',
      'README.md',
      'api.md',
      'noxfile.py',
      'pyproject.toml',
      'requirements-dev.lock',
      'scripts/bootstrap',
      'scripts/format',
      'scripts/lint',
      'scripts/mock',
      'scripts/mock-spec.json',
      'scripts/test',
      'scripts/utils/ruffen-docs.py',
      'tests/__init__.py',
      'tests/api_resources/__init__.py',
      'tests/api_resources/test_cards.py',
      'tests/conftest.py',
      'tests/test_client.py',
      'tests/utils.py',
    ]);
    const typeScriptText = /TypeScript|npm install|yarn|import .* from '/;
    for (const path of paths) {
      expect(readFileSync(join(sdkRoot, path), 'utf8'), path).not.toMatch(typeScriptText);
    }
  });
});
