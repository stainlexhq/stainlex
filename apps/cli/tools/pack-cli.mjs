#!/usr/bin/env node
// Packs the published `@stainlex/cli` into the one tarball every later release stage uses: the
// tarball tests, the monitor image and the release workflow (release 0.1, R1, task 1107).
//
// The package is staged in a git-ignored directory (D-2): the bundle (`buildCliBundle`, task 1104),
// the publish `package.json` and `npm-shrinkwrap.json` (`buildReleaseManifest`, task 1105), the
// config schema (`schema/stainlex.json`, the bytes `stainlex schema` prints), the licences and the npm README. `npm pack` then writes `stainlex-cli-<version>.tgz` beside them, the
// name `release.yml` expects. `pnpm pack:cli` then runs every tarball check (`checkTarball`) and
// fails on any problem.
//
// Needs `pnpm build` first, as the bundle does. The manifests are written with `\n` line endings and
// `npm pack` writes fixed timestamps, so two packs of one commit carry the same integrity (P3).
//
// Usage: node apps/cli/tools/pack-cli.mjs [--out <dir>]   (`pnpm pack:cli` runs it)
//   --out  the staging directory (default: apps/cli/release, git-ignored)

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  KeyPathService,
  StainlexConfigSchemaService,
  stainlessConfigSchema,
  stainlexKeySets,
} from '@stainlex/config';

import { findNpmCli } from '../../../tools/lib/npm-cli.mjs';
import { releaseDependencyNames } from '../src/constants/release-package.constant.ts';
import { buildCliBundle } from './bundle-cli.mjs';
import { buildReleaseManifest } from './release-manifest.mjs';
import { checkTarball } from './tarball-checks.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const repositoryRoot = resolve(packageRoot, '..', '..');

/** The files staged beside the bundle, each with where it is copied from. */
const stagedFiles = [
  { name: 'LICENSE', source: join(repositoryRoot, 'LICENSE') },
  { name: 'LICENSE-EXCEPTION', source: join(repositoryRoot, 'LICENSE-EXCEPTION') },
  { name: 'README.md', source: join(packageRoot, 'README.md') },
];

/**
 * Writes a JSON document as the manifests are written: two-space indent, `\n` line endings.
 *
 * @param {string} path the file
 * @param {unknown} document the JSON value
 */
function writeJson(path, document) {
  writeFileSync(path, `${JSON.stringify(document, null, 2)}\n`);
}

/**
 * Writes the `stainlex.yml` schema to `<outDirectory>/schema/stainlex.json`, as `stainlex schema` prints
 * it: the composed schema, two-space indent, one trailing `\n`. The website serves the same bytes at the
 * schema URL (D182).
 *
 * @param {string} outDirectory the staging directory
 */
function writeConfigSchema(outDirectory) {
  const schema = new StainlexConfigSchemaService(
    stainlessConfigSchema,
    stainlexKeySets,
    new KeyPathService(),
  ).compose();
  mkdirSync(join(outDirectory, 'schema'), { recursive: true });
  writeJson(join(outDirectory, 'schema', 'stainlex.json'), schema);
}

/**
 * Removes what an earlier pack left in the staging directory: its `dist/` and its tarballs. Neither
 * holds a link, and `rmSync` removes a link rather than following it.
 *
 * @param {string} outDirectory the staging directory
 */
function clearStaging(outDirectory) {
  rmSync(join(outDirectory, 'dist'), { recursive: true, force: true });
  rmSync(join(outDirectory, 'schema'), { recursive: true, force: true });
  for (const name of readdirSync(outDirectory).filter((entry) => entry.endsWith('.tgz'))) {
    rmSync(join(outDirectory, name));
  }
}

/**
 * Runs `npm pack` in the staged package and reads what it reports.
 *
 * @param {string} outDirectory the staged package
 * @returns {import('./pack-cli.mjs').IPackedCli} the tarball, its size and its integrity
 * @throws {Error} when `npm pack` does not exit 0
 */
function runNpmPack(outDirectory) {
  const args = ['pack', '--json', '--ignore-scripts'];
  const outcome = spawnSync(process.execPath, [findNpmCli(), ...args], {
    cwd: outDirectory,
    encoding: 'utf8',
  });
  if (outcome.status !== 0) {
    throw new Error(`npm ${args.join(' ')} failed (${String(outcome.status)}):\n${outcome.stderr}`);
  }
  const [report] = JSON.parse(outcome.stdout);
  const tarballPath = join(outDirectory, report.filename);
  return {
    tarballPath,
    packageDirectory: outDirectory,
    sizeBytes: statSync(tarballPath).size,
    integrity: report.integrity,
  };
}

/**
 * Stages the published package in `outDirectory` and packs it.
 *
 * @param {string} outDirectory the staging directory, created when missing
 * @returns {Promise<import('./pack-cli.mjs').IPackedCli>} the tarball, its size and its integrity
 * @throws {Error} when the bundle fails (an asset is missing, esbuild fails), `pnpm-lock.yaml` cannot
 *   pin a release dependency, or `npm pack` fails
 */
export async function packCli(outDirectory) {
  mkdirSync(outDirectory, { recursive: true });
  clearStaging(outDirectory);
  await buildCliBundle(outDirectory, releaseDependencyNames);
  const { packageJson, shrinkwrap } = buildReleaseManifest(repositoryRoot);
  writeJson(join(outDirectory, 'package.json'), packageJson);
  writeJson(join(outDirectory, 'npm-shrinkwrap.json'), shrinkwrap);
  writeConfigSchema(outDirectory);
  for (const { name, source } of stagedFiles) {
    copyFileSync(source, join(outDirectory, name));
  }
  return runNpmPack(outDirectory);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const packed = await packCli(resolve(values.out ?? join(packageRoot, 'release')));
  const problems = checkTarball(packed.tarballPath);
  console.log(`${packed.tarballPath}\n${packed.sizeBytes} bytes\n${packed.integrity}`);
  if (problems.length > 0) {
    console.error(`${problems.join('\n')}\n\n${problems.length} problem(s) in the tarball.`);
    process.exitCode = 1;
  }
}
