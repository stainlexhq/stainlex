#!/usr/bin/env node
// Builds a fixed list of fixtures with the built CLI and writes `determinism-<os>.json`: per fixture,
// a tree hash and a POSIX-path -> SHA-256 map of the SDK the build wrote. CI runs this on each
// operating system and `tools/compare-determinism.mjs` diffs the results (P3: same input, same bytes,
// on every machine).
//
// Nothing machine-specific reaches the manifest: no absolute path, timestamp or OS name (the OS is
// only in the file name). A divergence is a writer bug and is fixed in the writer, never by
// excluding a file here.
//
// Types named in the JSDoc (`IFixtureSource`, `ITreeManifest`) live in
// `test/support/interfaces/i-determinism-manifest.ts`.
//
// Needs `pnpm build` first (it runs `apps/cli/dist/main.js` unless `--cli` names another bin; the
// bin is run with `node`, so an installed stainlex CLI's `main.js` can be hashed against the
// repository build's). Each fixture is copied to a scratch
// directory outside the repository, laid out as `<scratch>/<fixture>/fixtures/<fixture>` so the
// conformance fixtures' `../../.fixtures/<name>/sdk` output also lands in scratch.
//
// Usage: node tools/hash-build-output.mjs [--out <directory>] [--os <label>] [--cli <path>]
//   --out  where `determinism-<os>.json` is written (default: the current directory)
//   --os   the label in the file name (default: `process.platform`)
//   --cli  the CLI entry point to build with, run with `node` (default: `apps/cli/dist/main.js`
//          in this repository; a relative path is resolved from the current directory)

import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listDeterminismFixtures } from '../test/support/determinism-fixtures.mts';
import { stageFixture } from '../test/support/stage-fixture.mts';
import {
  requireExpectedFixtures,
  requireWrittenOutputPath,
} from '../test/support/determinism-checks.mts';
import { generatePostmanFixture } from './lib/postman-fixture-generation.mjs';
import { resolveSeededCheckEnvironment } from './lib/seeded-check-environment.mjs';
import { buildTreeManifest } from '../test/support/tree-manifest.mts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
/** The CLI's JSON document for a fixture is a few KB; this is generous, never silently truncating. */
const cliOutputLimitBytes = 64 * 1024 * 1024;
const cliTimeoutMs = 240_000;

/**
 * The targets `stainlex build` leaves out until M20 task 1568. The repository's own build gets a preload that
 * switches them on; a packed CLI cannot, so with `--cli` their fixtures are left out.
 */
const previewTargets = ['docs', 'openapi'];
const previewTargetsPreload = pathToFileURL(
  join(repositoryRoot, 'test/support/preview-targets-shipped.mts'),
).href;

/**
 * Reads one `--flag value` pair from the command line.
 *
 * @param {string} flag the flag, such as `--out`
 * @param {string} fallback the value when the flag is absent
 * @returns {string} the flag's value
 */
function readFlag(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index === -1) {
    return fallback;
  }
  const value = process.argv[index + 1];
  if (value === undefined) {
    console.error(`${flag} needs a value.`);
    process.exit(2);
  }
  return value;
}

/**
 * Runs the CLI in a fixture's scratch directory.
 *
 * @param {string[]} cliArguments the arguments after `main.js`
 * @param {string} workingDirectory the directory to run in
 * @param {string[]} nodeArguments the arguments before `main.js`
 * @returns {import('node:child_process').SpawnSyncReturns<string>} the finished process
 */
function runCli(cliArguments, workingDirectory, nodeArguments = []) {
  return spawnSync(process.execPath, [...nodeArguments, cliPath, ...cliArguments], {
    cwd: workingDirectory,
    // Python and Go builds check their SDKs offline on the seeded caches (the determinism job seeds them), so no
    // check reaches the network; a job with no uv writes Python "not checked". The written bytes are the same
    // either way (task 1350).
    env: { ...process.env, ...resolveSeededCheckEnvironment(repositoryRoot) },
    encoding: 'utf8',
    maxBuffer: cliOutputLimitBytes,
    timeout: cliTimeoutMs,
  });
}

/**
 * Builds one fixture in a scratch copy and hashes the SDK the CLI reports writing.
 *
 * @param {IFixtureSource} fixture the fixture
 * @param {string} scratchRoot a directory to build in
 * @returns {ITreeManifest} the SDK's manifest
 */
function buildFixture(fixture, scratchRoot) {
  const slug = fixture.name.replaceAll('/', '-');
  const workingDirectory = join(scratchRoot, slug, 'fixtures', slug);
  mkdirSync(workingDirectory, { recursive: true });
  if (fixture.initSpecFileName === null) {
    stageFixture(fixture.directory, workingDirectory);
  } else {
    // The `init` fixture is the spec alone: `stainlex init` writes the config and the workspace file.
    copyFileSync(
      join(fixture.directory, fixture.initSpecFileName),
      join(workingDirectory, fixture.initSpecFileName),
    );
    const init = runCli(
      ['--spec', fixture.initSpecFileName, 'init', '--format', 'json'],
      workingDirectory,
    );
    if (init.status !== 0) {
      throw new Error(`${fixture.name}: stainlex init exited ${init.status}.
${init.stdout}${init.stderr}`);
    }
  }

  if (fixture.specDirectory !== undefined) {
    const specName = basename(fixture.specDirectory);
    cpSync(fixture.specDirectory, join(workingDirectory, '../../openapi', specName), {
      recursive: true,
    });
  }

  if (fixture.target === 'postman') {
    return buildTreeManifest(generatePostmanFixture(cliPath, fixture, workingDirectory));
  }
  const targets = [...fixture.dependencyTargets, fixture.target];
  const run = runCli(
    [
      'build',
      ...targets.flatMap((target) => ['--target', target]),
      '--skip-tests',
      '--format',
      'json',
    ],
    workingDirectory,
    previewTargets.includes(fixture.target) ? ['--import', previewTargetsPreload] : [],
  );
  const outputPath = requireWrittenOutputPath(fixture.name, targets, {
    status: run.status,
    signal: run.signal,
    errorMessage: run.error?.message ?? null,
    stdout: run.stdout ?? '',
    stderr: run.stderr ?? '',
  });
  return buildTreeManifest(resolve(workingDirectory, outputPath));
}

const outDirectory = resolve(readFlag('--out', process.cwd()));
const osLabel = readFlag('--os', process.platform);
const cliPath = resolve(readFlag('--cli', join(repositoryRoot, 'apps/cli/dist/main.js')));
const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-determinism-'));

try {
  /** @type {IFixtureManifests} */
  const fixtures = {};
  const sources = listDeterminismFixtures(repositoryRoot);
  requireExpectedFixtures(sources.map((source) => source.name));
  const isRepositoryCli = !process.argv.includes('--cli');
  for (const fixture of sources.filter(
    ({ target }) => isRepositoryCli || !previewTargets.includes(target),
  )) {
    fixtures[fixture.name] = buildFixture(fixture, scratchRoot);
  }
  mkdirSync(outDirectory, { recursive: true });
  const manifestPath = join(outDirectory, `determinism-${osLabel}.json`);
  writeFileSync(manifestPath, `${JSON.stringify({ fixtures }, null, 2)}\n`);
  console.log(`wrote ${manifestPath} (${Object.keys(fixtures).length} fixtures)`);
} finally {
  rmSync(scratchRoot, { recursive: true, force: true });
}
