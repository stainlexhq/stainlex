#!/usr/bin/env node
// Seeds the offline Python wheelhouse and the uv-managed interpreters that the generated Python SDK's
// conformance and e2e install from.
//
// THIS SCRIPT USES THE NETWORK. It is the only place the Python toolchain reads it (D97). It installs
// the uv-managed CPython of every `PYTHON_INTERPRETERS` entry into `.cache/uv-python/` (the repo-local
// `UV_PYTHON_INSTALL_DIR`), then downloads the exact wheels in `tools/seeds/python-wheels.txt` into
// `.cache/wheelhouse/`, once per interpreter, with an exact pip run on that interpreter. pip checks
// every download against the sha256 hashes in that file. Every install after that is offline,
// hash-checked and on a seeded interpreter (`resolvePythonEnvironment`):
//
//   UV_PYTHON_INSTALL_DIR=.cache/uv-python UV_PYTHON_PREFERENCE=only-managed
//   uv pip install --offline --no-index --require-hashes --find-links .cache/wheelhouse
//     -r <requirements from renderInstallRequirements>
//
// The wheels are platform wheels for the machine that seeds them, one per interpreter's ABI
// (pydantic-core is compiled). The cache key therefore covers the pins, the platform, the CPU
// architecture, every interpreter's version and ABI tag, the pip version and the uv version (the uv
// release decides which CPython build a minor version installs, so upgrading uv re-seeds); caches
// restored on another platform miss and name `pnpm seed:python`. Both caches record the same key. Each pin is
// downloaded on its own with `--no-deps`: pydantic v1 and v2 are both pinned (the Pydantic matrix) and
// cannot be resolved together, and the list names the transitive wheels itself. pip skips a pin whose
// environment marker does not hold on the interpreter it runs on. Re-seeding empties both caches
// first, so they hold exactly what the pins and interpreters name.
//
// Usage: node tools/seed-python-wheelhouse.mjs      (or `pnpm seed:python`)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { interpreterCache, resolvePythonEnvironment } from './lib/python-environment.mjs';
import { loadPins, markSeeded, requireSeeded, runStep } from './lib/seed-cache.mjs';

export { resolvePythonEnvironment };

/** The pnpm script that seeds this cache, named in the failure on a miss. */
export const seedCommand = 'pnpm seed:python';

/** The pin list, relative to the repository root. */
export const pinFile = 'tools/seeds/python-wheels.txt';

/**
 * The uv-managed Pythons the seed installs and downloads wheels for: the lowest `requires-python` a
 * new SDK declares and the highest Python the generated `scripts/test` runs (S9, M5 design §3.0.6).
 * Each ABI tag is the one compiled wheels (pydantic-core) are built for.
 *
 * @type {readonly import('./interfaces/seed-plan.interface.ts').IPythonInterpreter[]}
 */
export const PYTHON_INTERPRETERS = [
  { version: '3.9', abiTag: 'cp39' },
  { version: '3.14', abiTag: 'cp314' },
];

/** The Python the skeleton's e2e and the process specs run on by default: the highest seeded. */
export const PYTHON_VERSION = '3.14';

/** The exact pip the downloads run with. */
const PIP_VERSION = '24.3.1';

/** The wheelhouse, relative to the repository root. */
const wheelhouseCache = '.cache/wheelhouse';

/**
 * What decides which wheel files and interpreters the seed fetches, as cache key lines.
 *
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} host - the machine seeding.
 * @param {string} uvVersion - what `uv --version` prints, which decides each interpreter's build.
 * @returns {string[]} the platform, architecture, every interpreter's version and ABI, pip and uv.
 */
function describeSeedTarget(host, uvVersion) {
  return [
    `platform=${host.platform}`,
    `arch=${host.arch}`,
    ...PYTHON_INTERPRETERS.map(({ version, abiTag }) => `python=${version}/${abiTag}`),
    `pip=${PIP_VERSION}`,
    `uv=${uvVersion}`,
  ];
}

/**
 * The variable `@stainlex/core`'s `ToolchainService` reads uv from. The seed tools cannot import the
 * core (CI computes this key before `pnpm build`), so the seed resolves uv the same way: this
 * variable when set, otherwise `uv` on `PATH`.
 */
const uvToolchainVariable = 'STAINLEX_TOOLCHAIN_UV';

/**
 * Resolves the uv the seed runs and the cache key describes, as `ToolchainService` does.
 *
 * @returns {string} `STAINLEX_TOOLCHAIN_UV` when set, otherwise `uv`, found on `PATH` when spawned.
 */
export function resolveUvExecutable() {
  const override = process.env[uvToolchainVariable];
  return override === undefined || override === '' ? 'uv' : override;
}

/**
 * Asks a uv for its version.
 *
 * @param {string} repositoryRoot - the stainlex checkout, where uv runs.
 * @param {string} uvExecutable - the uv to ask.
 * @returns {string} what `uv --version` prints, such as `uv 0.10.2`.
 * @throws {Error} a `Toolchain/NotFound` line, as `ToolchainService` words it, when uv cannot run.
 */
function readUvVersion(repositoryRoot, uvExecutable) {
  const outcome = spawnSync(uvExecutable, ['--version'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (outcome.error !== undefined || outcome.status !== 0) {
    throw new Error(
      `Toolchain/NotFound: uv was not found. Set ${uvToolchainVariable} to its executable or put it on PATH. Install uv from https://astral.sh/uv.`,
    );
  }
  return outcome.stdout.trim();
}

/**
 * Computes the cache key both caches record: the pins plus the platform, architecture, interpreters,
 * pip and uv.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {string} [uvVersion] - what `uv --version` prints; defaults to asking the uv
 *   `resolveUvExecutable` names.
 * @returns {string} the 64-character hex key.
 */
export function computePythonCacheKey(
  repositoryRoot,
  host = currentHost(),
  uvVersion = readUvVersion(repositoryRoot, resolveUvExecutable()),
) {
  return loadPins(join(repositoryRoot, pinFile), describeSeedTarget(host, uvVersion)).cacheKey;
}

/**
 * The machine this process runs on.
 *
 * @returns {import('./interfaces/seed-plan.interface.ts').ISeedHost} its platform and architecture.
 */
function currentHost() {
  return { platform: process.platform, arch: process.arch };
}

/**
 * Finds a prerelease build among the seeded interpreters of one Python version, by uv's directory
 * name (`cpython-3.14.0rc1-<platform>`). An old uv offers only a release candidate for a new minor,
 * and pydantic 2.12 cannot define a model on 3.14.0rc1 (its `typing._eval_type` lacks
 * `prefer_fwd_module`), so the specs skip what needs Pydantic v2 there instead of failing.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} version - the Python version, such as `3.14`.
 * @returns {string | null} why the seeded interpreter cannot run Pydantic v2 work, naming the fix, or
 *   `null` when it is a final release or not seeded.
 */
export function describePrereleaseInterpreter(repositoryRoot, version) {
  const directory = join(repositoryRoot, interpreterCache);
  const prereleaseName = new RegExp(
    `^cpython-${version.replace('.', '\\.')}\\.\\d+(?:a|b|rc)\\d+-`,
    'u',
  );
  const prerelease = existsSync(directory)
    ? readdirSync(directory)
        .sort()
        .find((name) => prereleaseName.test(name))
    : undefined;
  return prerelease === undefined
    ? null
    : `the seeded ${prerelease} is a prerelease that Pydantic v2 cannot run on: upgrade uv, then rerun \`${seedCommand}\``;
}

/**
 * Plans one hash-checked, dependency-free download of one pin on one interpreter.
 *
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedFile} requirementFile - the pin's file.
 * @param {import('./interfaces/seed-plan.interface.ts').IPythonInterpreter} interpreter - the Python.
 * @param {string} repositoryRoot - the stainlex checkout.
 * @returns {import('./interfaces/seed-plan.interface.ts').ISeedCommand} the download.
 */
function planDownload(requirementFile, interpreter, repositoryRoot) {
  return {
    command: resolveUvExecutable(),
    args: [
      'run',
      '--no-project',
      '--python',
      interpreter.version,
      '--with',
      `pip==${PIP_VERSION}`,
      'python',
      '-m',
      'pip',
      'download',
      '--no-deps',
      '--only-binary=:all:',
      '--require-hashes',
      '--dest',
      join(repositoryRoot, wheelhouseCache),
      '-r',
      requirementFile.path,
    ],
    cwd: repositoryRoot,
    env: resolvePythonEnvironment(repositoryRoot),
  };
}

/**
 * Names the seeded wheelhouse without asking uv anything, so a caller that only points an install at it
 * (the seeded check environment) runs on a machine without uv.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @returns {string} the wheelhouse directory.
 */
export function resolveWheelhouseDirectory(repositoryRoot) {
  return join(repositoryRoot, wheelhouseCache);
}

/**
 * Plans the seed without running it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} scratchDirectory - where the per-pin requirement files are written during the seed.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {string} [uvVersion] - what `uv --version` prints; defaults to asking the uv the seed runs.
 * @returns {import('./interfaces/seed-plan.interface.ts').IPythonSeedPlan} the caches, their key, the
 *   interpreter install, one hash-checked download per pin and interpreter, and the flags every
 *   offline install adds.
 */
export function planPythonSeed(repositoryRoot, scratchDirectory, host = currentHost(), uvVersion) {
  const wheelhouseDirectory = resolveWheelhouseDirectory(repositoryRoot);
  const { pins } = loadPins(join(repositoryRoot, pinFile));
  const requirementFiles = pins.map((pin, index) => ({
    path: join(scratchDirectory, `pin-${String(index)}.txt`),
    content: `${pin}\n`,
  }));
  return {
    wheelhouseDirectory,
    interpreterDirectory: join(repositoryRoot, interpreterCache),
    interpreters: PYTHON_INTERPRETERS,
    cacheKey: computePythonCacheKey(repositoryRoot, host, uvVersion),
    requirementFiles,
    interpreterInstallCommand: {
      command: resolveUvExecutable(),
      args: [
        'python',
        'install',
        '--no-bin',
        '--no-registry',
        ...PYTHON_INTERPRETERS.map(({ version }) => version),
      ],
      cwd: repositoryRoot,
      env: resolvePythonEnvironment(repositoryRoot),
    },
    downloadCommands: PYTHON_INTERPRETERS.flatMap((interpreter) =>
      requirementFiles.map((file) => planDownload(file, interpreter, repositoryRoot)),
    ),
    installFlags: [
      '--offline',
      '--no-index',
      '--require-hashes',
      '--find-links',
      wheelhouseDirectory,
    ],
  };
}

/**
 * Renders the hash-pinned requirements an offline install passes with `-r`, for one Pydantic major.
 * The pin list holds both majors, which cannot be installed together, so the other major's lines are
 * left out; every other pin stays, and `--require-hashes` needs them all. The installer skips a line
 * whose environment marker does not hold on the venv's Python.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {1 | 2} pydanticMajor - the Pydantic major to install.
 * @returns {string} the requirements file content.
 */
export function renderInstallRequirements(repositoryRoot, pydanticMajor) {
  const { pins } = loadPins(join(repositoryRoot, pinFile));
  const otherMajorLine = pydanticMajor === 1 ? /^pydantic(-core)?==2\./u : /^pydantic==1\./u;
  return `${pins.filter((pin) => !otherMajorLine.test(pin)).join('\n')}\n`;
}

/**
 * Fails, naming `pnpm seed:python`, unless the wheelhouse and the interpreters were both seeded for
 * the current pin list. Call it before an offline install so a miss is explained instead of
 * surfacing as a resolver or interpreter-not-found error.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @throws {Error} when either cache is missing or was seeded for other pins.
 */
export function requirePythonWheelhouse(repositoryRoot) {
  const cacheKey = computePythonCacheKey(repositoryRoot);
  requireSeeded(join(repositoryRoot, wheelhouseCache), cacheKey, seedCommand);
  requireSeeded(join(repositoryRoot, interpreterCache), cacheKey, seedCommand);
}

/**
 * Installs the interpreters, downloads every pinned wheel for each, online, and records the cache
 * key in both caches.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 */
export function seedPythonWheelhouse(repositoryRoot) {
  const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-seed-py-'));
  try {
    const plan = planPythonSeed(repositoryRoot, scratchDirectory);
    for (const directory of [plan.wheelhouseDirectory, plan.interpreterDirectory]) {
      rmSync(directory, { recursive: true, force: true });
      mkdirSync(directory, { recursive: true });
    }
    plan.requirementFiles.forEach(({ path, content }) => {
      writeFileSync(path, content);
    });
    runStep(plan.interpreterInstallCommand);
    plan.downloadCommands.forEach(runStep);
    markSeeded(plan.interpreterDirectory, plan.cacheKey);
    markSeeded(plan.wheelhouseDirectory, plan.cacheKey);
    console.log(`Python seeded: ${plan.wheelhouseDirectory} and ${plan.interpreterDirectory}`);
  } finally {
    rmSync(scratchDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedPythonWheelhouse(fileURLToPath(new URL('..', import.meta.url)));
}
