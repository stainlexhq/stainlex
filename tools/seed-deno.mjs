#!/usr/bin/env node
// Seeds the offline Deno the monitor's script sandbox runs on (F48, task 911; M8 task 717 reuses it).
//
// THIS SCRIPT USES THE NETWORK. It is the only place Deno is fetched, by pinned version and hash:
//
//   1. downloads the release zip named in `denoPins` (`@stainlex/monitor`) for this platform from GitHub and refuses
//      it unless its SHA-256 is the pinned one (stack decisions v6, S17), then places the binary in
//      `.cache/deno/`;
//   2. writes the pinned `deno.lock` (the full 11-package closure with every tarball integrity, R-18) into a
//      scratch directory and runs `deno cache --frozen` once for a module importing the four `npm:` script
//      libraries (S18) into the repo-local `DENO_DIR` that `STAINLEX_DENO_DIR` names (default
//      `.cache/deno-dir/`), with `DENO_NO_UPDATE_CHECK=1`. Frozen, Deno refuses any package or integrity the
//      lock does not already hold (spike 1110, F48 note of 2026-12-13). It fetches from `NPM_CONFIG_REGISTRY`
//      when set (a mirror, D-7) and records that registry, without credentials, in the `DENO_DIR`
//      (`.npm-registry`), as `monitor setup` does, because Deno files the packages under the registry's host
//      and the script sandbox must name it.
//
// Every run after that is offline: `deno run --no-prompt --cached-only --no-config --lock=<pinned lock> --frozen
// <script>` with `DENO_DIR` set loads the libraries from the cache (spike 904; the lock since task 1132, because a
// frozen cache holds npm metadata only for the four libraries).
// The key covers the version, this platform's zip hash, the libraries and the lock, so a cache restored on
// another platform, or after a lock change, misses.
//
// Usage: node tools/seed-deno.mjs      (or `pnpm seed:deno`)

import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EnvService } from '@stainlex/core';
import {
  denoCacheArguments,
  denoCacheLockFileName,
  denoCacheLayout,
  denoCacheModuleFileName,
  denoChildEnvironment,
  denoPins,
  denoRegistryRecordName,
  extractDenoExecutable,
  findRegistryRefusal,
  toNpmRegistryUrl,
  toRegistryRecord,
} from '@stainlex/monitor';

import {
  computeCacheKey,
  KEY_MARKER,
  markSeeded,
  requireSeeded,
  runStep,
} from './lib/seed-cache.mjs';

/** The pnpm script that seeds this cache, named in the failure on a miss. */
export const seedCommand = 'pnpm seed:deno';

/**
 * The machine this process runs on.
 *
 * @returns {import('./interfaces/seed-plan.interface.ts').ISeedHost} its platform and architecture.
 */
function currentHost() {
  return { platform: process.platform, arch: process.arch };
}

/**
 * Finds the pinned zip for a machine.
 *
 * @param {import('@stainlex/monitor').IDenoPins} pins - the pins.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} host - the machine.
 * @returns {import('@stainlex/monitor').IDenoPlatform} its zip.
 * @throws {Error} when the pins carry no zip for the platform.
 */
function requirePlatform(pins, host) {
  const found = pins.platforms.find(
    (entry) => entry.platform === host.platform && entry.arch === host.arch,
  );
  if (found === undefined) {
    throw new Error(`Deno ${pins.version} is not pinned for ${host.platform}-${host.arch}.`);
  }
  return found;
}

/**
 * Hashes what decides the seeded content into the cache key.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @returns {string} the 64-character hex key.
 */
export function computeDenoCacheKey(host = currentHost(), pins = denoPins) {
  const { sha256 } = requirePlatform(pins, host);
  return computeCacheKey(
    pins.libraries.map((library) => `${library.specifier} ${library.integrity}`),
    [`deno ${pins.version}`, `${host.platform}-${host.arch}`, sha256, JSON.stringify(pins.lock)],
  );
}

/**
 * Plans the seed without running it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {string} [denoDirectory] - the `DENO_DIR`; defaults to what `STAINLEX_DENO_DIR` names.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @returns {import('./interfaces/seed-plan.interface.ts').IDenoSeedPlan} the plan.
 * @throws {Error} when the pins carry no zip for the platform.
 */
export function planDenoSeed(
  repositoryRoot,
  host = currentHost(),
  denoDirectory = new EnvService().resolveDenoDirectory(),
  pins = denoPins,
) {
  const platform = requirePlatform(pins, host);
  const binaryDirectory = join(repositoryRoot, denoCacheLayout.seedDirectory);
  return {
    version: pins.version,
    archiveUrl: `${pins.releaseUrl}/${platform.asset}`,
    archiveSha256: platform.sha256,
    binaryDirectory,
    executablePath: join(binaryDirectory, host.platform === 'win32' ? 'deno.exe' : 'deno'),
    denoDirectory: resolve(repositoryRoot, denoDirectory),
    cacheKey: computeDenoCacheKey(host, pins),
    moduleSource: `${pins.libraries.map((library) => `import '${library.specifier}';`).join('\n')}\n`,
  };
}

/**
 * Refuses a zip that is not the pinned release.
 *
 * @param {Buffer} archive - the downloaded zip.
 * @param {string} expectedSha256 - the pinned hash.
 * @throws {Error} naming both hashes when they differ.
 */
export function verifyDenoArchive(archive, expectedSha256) {
  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== expectedSha256) {
    throw new Error(
      `The downloaded Deno archive has SHA-256 ${actual}, not the pinned ${expectedSha256}. It was not installed.`,
    );
  }
}

/**
 * Fails, naming `pnpm seed:deno`, unless the binary and the libraries were seeded for the pins.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @throws {Error} when either directory is missing or was seeded for other pins.
 */
export function requireDenoSeed(repositoryRoot, host = currentHost(), pins = denoPins) {
  const { binaryDirectory, denoDirectory, cacheKey } = planDenoSeed(
    repositoryRoot,
    host,
    undefined,
    pins,
  );
  requireSeeded(binaryDirectory, cacheKey, seedCommand);
  requireSeeded(denoDirectory, cacheKey, seedCommand);
}

/**
 * Downloads a URL with Node's `fetch`.
 *
 * @param {string} url - what to fetch.
 * @returns {Promise<Buffer>} the body.
 * @throws {Error} on a non-success status.
 */
async function fetchArchive(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}.`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Clears the `DENO_DIR` marker so a failed re-seed never leaves a trusted marker beside a bad cache, downloads and
 * verifies Deno, caches the libraries into `DENO_DIR` online against the pinned lock with `deno cache --frozen` from
 * the registry `NPM_CONFIG_REGISTRY` names (npm's own when unset), records that registry without credentials in
 * `DENO_DIR` for the script sandbox, and records the key in both.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {(url: string) => Promise<Buffer>} [download] - fetches the zip; defaults to `fetch`.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to
 *   this one.
 * @param {(step: import('./interfaces/seed-plan.interface.ts').ISeedCommand) => void} [runCache] - runs
 *   the `deno cache` step; defaults to `runStep`.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @returns {Promise<string>} the cache key.
 * @throws {Error} when `NPM_CONFIG_REGISTRY` is not an http or https URL (nothing is seeded), the
 *   zip's hash differs (nothing is installed) or `deno cache` fails.
 */
export async function seedDeno(
  repositoryRoot,
  download = fetchArchive,
  host = currentHost(),
  runCache = runStep,
  pins = denoPins,
) {
  const plan = planDenoSeed(repositoryRoot, host, undefined, pins);
  const configuredRegistry = new EnvService().resolveNpmRegistry();
  const registryRefusal = findRegistryRefusal(configuredRegistry);
  if (registryRefusal !== null) {
    throw new Error(registryRefusal);
  }
  const registry = toNpmRegistryUrl(configuredRegistry);
  rmSync(join(plan.denoDirectory, KEY_MARKER), { force: true });
  const archive = await download(plan.archiveUrl);
  verifyDenoArchive(archive, plan.archiveSha256);
  rmSync(plan.binaryDirectory, { recursive: true, force: true });
  mkdirSync(plan.binaryDirectory, { recursive: true });
  writeFileSync(plan.executablePath, extractDenoExecutable(archive));
  chmodSync(plan.executablePath, 0o755);
  mkdirSync(plan.denoDirectory, { recursive: true });
  const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-seed-deno-'));
  try {
    writeFileSync(join(scratchDirectory, denoCacheModuleFileName), plan.moduleSource);
    writeFileSync(join(scratchDirectory, denoCacheLockFileName), JSON.stringify(pins.lock));
    runCache({
      command: plan.executablePath,
      args: [...denoCacheArguments],
      cwd: scratchDirectory,
      env: { DENO_DIR: plan.denoDirectory, NPM_CONFIG_REGISTRY: registry, ...denoChildEnvironment },
    });
  } finally {
    rmSync(scratchDirectory, { recursive: true, force: true });
  }
  writeFileSync(join(plan.denoDirectory, denoRegistryRecordName), toRegistryRecord(registry));
  markSeeded(plan.binaryDirectory, plan.cacheKey);
  markSeeded(plan.denoDirectory, plan.cacheKey);
  return plan.cacheKey;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const cacheKey = await seedDeno(repositoryRoot);
  const { executablePath, denoDirectory } = planDenoSeed(repositoryRoot);
  console.log(`deno seeded: ${executablePath}, DENO_DIR ${denoDirectory} (key ${cacheKey})`);
}
