import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import {
  buildAnthropicSdk,
  buildConformanceFixtureSdks,
  canImport,
  createCheckerVenv,
  type IPythonSdkBuild,
  linkSdkIntoVenv,
  readPinnedPythonMinor,
  readPyrightVersion,
  resolvePyrightCommand,
  runMypy,
  runPyright,
} from './python-typecheck-support.js';
import {
  PYTHON_INTERPRETERS,
  requirePythonWheelhouse,
  seedCommand as pythonSeedCommand,
} from '../../tools/seed-python-wheelhouse.mjs';
import { pinFile as pyrightPinFile, planPyrightSeed } from '../../tools/seed-pyright.mjs';

/**
 * M5a gate 427, end to end (`f22-acceptance-5`): pyright 1.1.399 in strict mode and mypy 1.17 report
 * 0 errors on every Python SDK the writer builds from a conformance fixture and on the Anthropic-spec
 * SDK, on the lowest and the highest seeded Python.
 *
 * @remarks
 * - Each SDK is checked as its own `scripts/lint` checks it: `mypy .` and `pyright` in its root, under
 *   its `pyproject.toml` (`[tool.mypy]`, `[tool.pyright]`, both from I `pyproject.toml:141-211@12b6674`),
 *   with the dev dependencies installed offline and the SDK installed in development mode, as
 *   `scripts/bootstrap`'s `rye sync` or `uv sync` installs it (`linkSdkIntoVenv`).
 * - Both seeded interpreters (`PYTHON_INTERPRETERS`, 3.9 and 3.14) run both checkers. mypy checks the
 *   interpreter's own version (no `python_version` in `[tool.mypy]`); pyright keeps the SDK's
 *   `pythonVersion = "3.9"` (`[tool.pyright]`, as I and O pin it), so its 3.14 leg differs only in the
 *   installed packages it resolves imports through. The SDK's own config is never overridden.
 * - A fixture is given `targets.python.package_name: acme`, as conformance gives it. The fixtures the
 *   writer refuses are listed, never type-checked: an SDK that was not written has no error count.
 * - pyright comes from `pnpm seed:pyright` (npm, stack decisions v3 S10) or `STAINLEX_TOOLCHAIN_PYRIGHT`,
 *   resolved by core's `ToolchainService`; a run with neither fails with `Toolchain/NotFound` and the
 *   seed command. nox, which `noxfile.py` imports and L and I install as a dev dependency
 *   (`L pyproject.toml:58@a345491`, `I pyproject.toml:57@12b6674`), must be in the wheelhouse; a run
 *   without it fails naming `pnpm seed:python` once every other error is gone.
 */

/** Writing 30 SDKs, two venvs and two checkers over 17 SDKs on each. */
const gateTimeoutMs = 1_800_000;

/** The lowest and the highest seeded Python, which F22 acceptance 1 and 5 are proved on. */
const checkedPythonVersions: readonly string[] = [
  PYTHON_INTERPRETERS[0]?.version ?? '',
  PYTHON_INTERPRETERS.at(-1)?.version ?? '',
];

/** One checker over one SDK. */
const checkTimeoutMs = 300_000;

/** The fixtures whose Python SDK the writer builds. */
const writtenFixtureNames: readonly string[] = [
  'auth',
  'auth-legacy',
  'auth-oauth',
  'basic',
  'browser',
  'browser-dangerous-allow',
  'client-core-static',
  'client-quiet-static',
  'json-media-types',
  'log-secret-fields',
  'mcp',
  'mcp-oauth',
  'pagination',
  'pagination-body-cursor',
  'pagination-body-cursor-two-way',
  'pagination-continue-on-empty',
  'pagination-cursor',
  'pagination-cursor-header',
  'pagination-cursor-id',
  'pagination-cursor-page',
  'pagination-cursor-url',
  'pagination-cursor-url-header',
  'pagination-fake-page',
  'pagination-fake-page-array',
  'pagination-nested',
  'pagination-offset',
  'pagination-offset-no-total',
  'pagination-page-number',
  'pagination-page-number-no-fields',
  'pagination-single',
  // Written since M18 tasks 1432, 1433 and 1435 (its header parameter, raw body beside a query parameter and
  // positional array body).
  'parameters',
  'serialisation-plain',
  'serialisation-plain-repeat-dots',
  'serialisation-whole-body',
  'streaming',
  'streaming-jsonl',
  'uploads-files',
  'uploads-files-repeat',
];

/** The fixtures the writer refuses, each for the shapes gate 425 lists `notWritten`. */
const refusedFixtureNames: readonly string[] = [
  'auth-shared-header',
  'client-core',
  'client-quiet',
  'serialisation',
  'serialisation-repeat-dots',
  'streaming-default',
  'streaming-handlers',
  'uploads',
  'uploads-repeat',
  'webhooks',
  'websocket',
  'websocket-header-key',
];

/** The start of a mypy error in `noxfile.py`, which needs nox installed. */
const noxfileErrorPrefix = 'noxfile.py:';

/** Where a pyright error in `noxfile.py` names its file: `<sdk>\\noxfile.py: <rule>: …`. */
const noxfilePyrightPattern = /[\\/]noxfile\.py: /u;

/** Every SDK the gate checks: each written fixture, then the Anthropic-spec SDK. */
const checkedSdkNames: readonly string[] = [...writtenFixtureNames, 'anthropic'];

/** Each Python with each SDK, as the checkers' cases. */
const checkCases: ReadonlyArray<readonly [string, string]> = checkedPythonVersions.flatMap(
  (version) => checkedSdkNames.map((name) => [version, name] as const),
);

const scratchRoot = resolveSuiteScratchRoot('m5-python-typecheck');

/**
 * Finds a written fixture's SDK.
 *
 * @param builds - the fixture builds.
 * @param name - the fixture.
 * @returns the SDK's root.
 */
function requireSdkDirectory(builds: readonly IPythonSdkBuild[], name: string): string {
  const sdkDirectory = builds.find((build) => build.name === name)?.sdkDirectory ?? null;
  if (sdkDirectory === null) {
    throw new Error(`the ${name} fixture's SDK was not written`);
  }
  return sdkDirectory;
}

describe('M5a gate 427: pyright strict and mypy report 0 errors on the Python SDKs', () => {
  let builds: IPythonSdkBuild[];
  let fixtureBuilds: IPythonSdkBuild[];
  let anthropicBuild: IPythonSdkBuild;
  const pythons = new Map<string, string>();
  let isNoxInstalled: boolean;

  /**
   * The checked SDK's root, linked into the venv of the given Python.
   *
   * @param version - the Python.
   * @param name - the SDK.
   * @returns the venv's Python and the SDK's root.
   */
  async function prepareCheck(version: string, name: string): Promise<readonly [string, string]> {
    const python = pythons.get(version) ?? '';
    const sdkDirectory = requireSdkDirectory(builds, name);
    await linkSdkIntoVenv(python, sdkDirectory);
    return [python, sdkDirectory];
  }

  /**
   * Fails naming the nox seed once the only errors left are in `noxfile.py`.
   *
   * @throws Error naming `pnpm seed:python` when nox is not installed.
   */
  function requireNox(): void {
    if (!isNoxInstalled) {
      throw new Error(
        `nox is not in the seeded wheelhouse, and noxfile.py imports it: add nox and its dependencies, hash-pinned, to tools/seeds/python-wheels.txt and run \`${pythonSeedCommand}\` once, online.`,
      );
    }
  }

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    requirePythonWheelhouse(repositoryRoot);
    fixtureBuilds = await buildConformanceFixtureSdks(scratchRoot);
    anthropicBuild = await buildAnthropicSdk(scratchRoot);
    builds = [...fixtureBuilds, anthropicBuild];
    for (const version of checkedPythonVersions) {
      pythons.set(version, await createCheckerVenv(scratchRoot, version));
    }
    isNoxInstalled = await canImport(pythons.get(checkedPythonVersions[0] ?? '') ?? '', 'nox');
  }, gateTimeoutMs);

  it('writes every fixture the Python writer admits, lists the refused ones, and pins one Python', () => {
    const written = fixtureBuilds.filter(({ sdkDirectory }) => sdkDirectory !== null);
    expect(written.map(({ name }) => name)).toEqual(writtenFixtureNames);
    expect(
      fixtureBuilds.filter(({ sdkDirectory }) => sdkDirectory === null).map(({ name }) => name),
    ).toEqual(refusedFixtureNames);
    const minors = new Set(
      written.map(({ name }) => readPinnedPythonMinor(requireSdkDirectory(written, name))),
    );
    expect([...minors]).toEqual([checkedPythonVersions[0]]);
  });

  it('writes the Anthropic-spec SDK, refusing no shape', () => {
    expect(anthropicBuild.refusals).toEqual([]);
    expect(anthropicBuild.sdkDirectory).not.toBeNull();
  });

  it.each(checkCases)(
    'mypy 1.17 on Python %s reports 0 errors on the %s SDK',
    async (version, name) => {
      const [python, sdkDirectory] = await prepareCheck(version, name);
      const { errors, summary } = await runMypy(
        python,
        sdkDirectory,
        join(scratchRoot, `mypy-cache-${version}-${name}`),
      );

      expect(errors.filter((line) => !line.startsWith(noxfileErrorPrefix))).toEqual([]);
      if (errors.length > 0) {
        requireNox();
      }
      expect(errors).toEqual([]);
      expect(summary).toMatch(/^Success: no issues found/u);
    },
    checkTimeoutMs,
  );

  it.each(checkCases)(
    'pyright 1.1.399 strict on Python %s reports 0 errors on the %s SDK',
    async (version, name) => {
      const pyright = resolvePyrightCommand();
      expect(await readPyrightVersion(pyright), pyrightPinFile).toBe(
        `pyright ${planPyrightSeed(repositoryRoot).version}`,
      );
      const [python, sdkDirectory] = await prepareCheck(version, name);
      const errors = await runPyright(pyright, python, sdkDirectory);

      expect(errors.filter((line) => !noxfilePyrightPattern.test(line))).toEqual([]);
      if (errors.length > 0) {
        requireNox();
      }
      expect(errors).toEqual([]);
    },
    checkTimeoutMs,
  );
});
