#!/usr/bin/env node
// Seeds the pinned Postman converter specs and CI load offline (F49, task 1419).
//
// THIS SCRIPT USES THE NETWORK. It is the only place the converter is fetched for specs: it copies the pinned
// `package.json` and `package-lock.json` (`packages/postman/converter/`) into `.cache/postman-converter/` and runs
// `npm ci --ignore-scripts` there, which refuses any tarball whose integrity differs from the lock's. It installs from
// `NPM_CONFIG_REGISTRY` when set (npm reads it itself).
//
// The directory is exactly what `stainlex postman setup` makes: the two files, `node_modules`, and the `.seed-key`
// marker holding the SHA-256 of the lock's bytes (no newline), so setup and the loader trust it as installed. The key is
// `computePinnedSetupKey` from `@stainlex/postman`, the one function setup and the loader compare the marker with.
//
// Needs `pnpm build` first.
//
// Usage: node tools/seed-postman-converter.mjs      (or `pnpm seed:postman`)

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  computePinnedSetupKey,
  npmCiArguments,
  pinnedConverterDirectory,
  pinnedConverterFileNames,
  postmanConverterMarkerName,
  seededConverterCachePath,
} from '@stainlex/postman';

import { runStep } from './lib/seed-cache.mjs';

/**
 * Plans the seed without running it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} [pinnedDirectory] - the directory holding the pinned files; defaults to the pinned one.
 * @returns {import('./interfaces/seed-plan.interface.ts').IPostmanSeedPlan} the plan.
 */
export function planPostmanSeed(repositoryRoot, pinnedDirectory = pinnedConverterDirectory) {
  const converterDirectory = join(repositoryRoot, seededConverterCachePath);
  return {
    pinnedDirectory,
    converterDirectory,
    cacheKey: computePinnedSetupKey(pinnedDirectory),
    installCommand: {
      command: 'npm',
      args: [...npmCiArguments],
      cwd: converterDirectory,
      shell: process.platform === 'win32',
    },
  };
}

/**
 * Replaces the seeded directory with a fresh `npm ci` of the pinned files and writes the marker last, so a failed
 * install never leaves a trusted directory.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {(step: import('./interfaces/seed-plan.interface.ts').ISeedCommand) => void} [runInstall] - runs `npm ci`;
 *   defaults to `runStep`.
 * @param {string} [pinnedDirectory] - the directory holding the pinned files; defaults to the pinned one.
 * @returns {string} the cache key.
 * @throws {Error} when `npm ci` fails.
 */
export function seedPostman(
  repositoryRoot,
  runInstall = runStep,
  pinnedDirectory = pinnedConverterDirectory,
) {
  const plan = planPostmanSeed(repositoryRoot, pinnedDirectory);
  rmSync(plan.converterDirectory, { recursive: true, force: true });
  mkdirSync(plan.converterDirectory, { recursive: true });
  for (const fileName of pinnedConverterFileNames) {
    copyFileSync(join(pinnedDirectory, fileName), join(plan.converterDirectory, fileName));
  }
  runInstall(plan.installCommand);
  writeFileSync(join(plan.converterDirectory, postmanConverterMarkerName), plan.cacheKey);
  return plan.cacheKey;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const cacheKey = seedPostman(repositoryRoot);
  console.log(
    `postman converter seeded: ${planPostmanSeed(repositoryRoot).converterDirectory} (key ${cacheKey})`,
  );
}
