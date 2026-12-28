#!/usr/bin/env node
// Seeds what the offline tarball install tests need (release 0.1, R3, task 1120; the tests are 1122 and 1123).
//
// THIS SCRIPT USES THE NETWORK. It is the only place the release install's inputs are fetched, each by pinned
// version and hash:
//
//   1. packs the CLI (`packCli`, task 1107) and runs `npm ci --cache .cache/npm-release` in the packed package, where
//      the shrinkwrap is a root lockfile, so the npm cache holds exactly the shrinkwrapped tree. It never installs
//      the tarball itself: npm honours a dependency's shrinkwrap only when the registry's packument says
//      `_hasShrinkwrap: true`, so `npm install <tarball>` re-resolves the tree afresh. The shrinkwrap carries no
//      `resolved` field, so npm takes each package from the registry by name and version and checks it against
//      the shrinkwrap's integrity; the seed then reads the installed tree's hidden lockfile and refuses any
//      package whose version or integrity is not the shrinkwrap's;
//   2. keeps the pinned Deno zips for this host and for linux-x64 as `.cache/deno-archive/<asset>`, each checked
//      against its pinned SHA-256;
//   3. keeps the packument and the tarball of every package of the pinned Deno lock under `.cache/deno-registry/`
//      (`<name>/packument.json`, reduced to the locked version, and `<name>/-/<basename>-<version>.tgz`, the layout the fake registry of spike 1110
//      serves), each tarball checked against the lock's integrity.
//
// The key covers the shrinkwrap's integrity list, the Deno pins, the two zips' hashes and the lock, so a change to
// any of them, or a cache restored on another platform, misses. The packed tarball's own integrity is not in the
// key: it changes with every commit and nothing in the cache depends on it.
//
// Every machine runs this once before `pnpm check` (CONTRIBUTING.md says so), as for
// `pnpm seed:deno`. Needs `pnpm build` first, as `packCli` does.
//
// Usage: node tools/seed-release-install.mjs      (or `pnpm seed:release-install`)

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { denoPins } from '@stainlex/monitor';

import { buildReleaseManifest } from '../apps/cli/tools/release-manifest.mjs';
import { packCli } from '../apps/cli/tools/pack-cli.mjs';
import { findNpmCli } from './lib/npm-cli.mjs';
import { computeCacheKey, markSeeded, requireSeeded, runStep } from './lib/seed-cache.mjs';
import { verifyDenoArchive } from './seed-deno.mjs';

/** The pnpm script that seeds these caches, named in the failure on a miss. */
export const seedCommand = 'pnpm seed:release-install';

/**
 * The registry the packages are fetched from, without a trailing slash. npm keys its cache by URL, so an offline
 * install from the seeded cache names this registry too (the tarball suite, task 1122).
 */
export const registryUrl = 'https://registry.npmjs.org';

/** The npm cache the tarball's install fills, relative to the repository root. */
const npmCache = '.cache/npm-release';

/** The Deno zips, relative to the repository root. */
const denoArchiveCache = '.cache/deno-archive';

/** The Deno script packages' packuments and tarballs, relative to the repository root. */
const denoRegistryCache = '.cache/deno-registry';

/** The platform whose zip is kept beside this host's, for the Linux image and CI. */
const linuxHost = { platform: 'linux', arch: 'x64' };

/**
 * The machine this process runs on.
 *
 * @returns {import('./interfaces/seed-plan.interface.ts').ISeedHost} its platform and architecture.
 */
function currentHost() {
  return { platform: process.platform, arch: process.arch };
}

/**
 * Finds the zips kept for a machine: its own and linux-x64's, once each.
 *
 * @param {import('@stainlex/monitor').IDenoPins} pins - the pins.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} host - the machine.
 * @returns {import('@stainlex/monitor').IDenoPlatform[]} the pinned zips.
 * @throws {Error} when the pins carry no zip for one of the platforms.
 */
function requireArchivePlatforms(pins, host) {
  return [host, linuxHost]
    .filter(
      (wanted, index, wantedHosts) =>
        wantedHosts.findIndex(
          (other) => other.platform === wanted.platform && other.arch === wanted.arch,
        ) === index,
    )
    .map((wanted) => {
      const found = pins.platforms.find(
        (entry) => entry.platform === wanted.platform && entry.arch === wanted.arch,
      );
      if (found === undefined) {
        throw new Error(
          `Deno ${pins.version} is not pinned for ${wanted.platform}-${wanted.arch}.`,
        );
      }
      return found;
    });
}

/**
 * Lists the shrinkwrap's installed packages as `<path> <integrity>` lines, the pin list of the key.
 *
 * @param {import('../apps/action/tools/toolchain-lockfile.mjs').IToolchainPackageLock} shrinkwrap - the published package's shrinkwrap.
 * @returns {string[]} one line per package; the project entry, which has no integrity, is left out.
 */
function listShrinkwrapIntegrities(shrinkwrap) {
  return Object.entries(shrinkwrap.packages)
    .filter(([path]) => path !== '')
    .map(([path, entry]) => `${path} ${entry.integrity ?? ''}`);
}

/**
 * Hashes what decides the seeded content into the cache key.
 *
 * @param {import('../apps/action/tools/toolchain-lockfile.mjs').IToolchainPackageLock} shrinkwrap - the published package's shrinkwrap.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to this one.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @returns {string} the 64-character hex key.
 * @throws {Error} when the pins carry no zip for this machine or linux-x64.
 */
export function computeReleaseInstallCacheKey(shrinkwrap, host = currentHost(), pins = denoPins) {
  return computeCacheKey(listShrinkwrapIntegrities(shrinkwrap), [
    `deno ${pins.version}`,
    ...requireArchivePlatforms(pins, host).map((entry) => `${entry.asset} ${entry.sha256}`),
    JSON.stringify(pins.lock),
  ]);
}

/**
 * Splits a lock key `name@version` at its last `@`, which a scoped name's first `@` precedes.
 *
 * @param {string} lockKey - the key, such as `chai@4.3.8`.
 * @returns {{ name: string, version: string }} the package.
 */
function splitLockKey(lockKey) {
  const at = lockKey.lastIndexOf('@');
  return { name: lockKey.slice(0, at), version: lockKey.slice(at + 1) };
}

/**
 * Plans the seed without running it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to this one.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @param {import('../apps/action/tools/toolchain-lockfile.mjs').IToolchainPackageLock} [shrinkwrap] - the published
 *   package's shrinkwrap; defaults to the one built from `pnpm-lock.yaml`.
 * @returns {import('./interfaces/seed-plan.interface.ts').IReleaseInstallSeedPlan} the plan.
 * @throws {Error} when the pins carry no zip for this machine or linux-x64.
 */
export function planReleaseInstallSeed(
  repositoryRoot,
  host = currentHost(),
  pins = denoPins,
  shrinkwrap = buildReleaseManifest(repositoryRoot).shrinkwrap,
) {
  const denoArchiveDirectory = join(repositoryRoot, denoArchiveCache);
  const denoRegistryDirectory = join(repositoryRoot, denoRegistryCache);
  return {
    npmCacheDirectory: join(repositoryRoot, npmCache),
    denoArchiveDirectory,
    denoRegistryDirectory,
    archives: requireArchivePlatforms(pins, host).map((entry) => ({
      asset: entry.asset,
      url: `${pins.releaseUrl}/${entry.asset}`,
      sha256: entry.sha256,
      path: join(denoArchiveDirectory, entry.asset),
    })),
    registryPackages: Object.entries(pins.lock.npm).map(([lockKey, locked]) => {
      const { name, version } = splitLockKey(lockKey);
      const basename = name.slice(name.lastIndexOf('/') + 1);
      const tarballName = `${basename}-${version}.tgz`;
      return {
        name,
        version,
        integrity: locked.integrity,
        packumentUrl: `${registryUrl}/${name}`,
        packumentPath: join(denoRegistryDirectory, name, 'packument.json'),
        tarballUrl: `${registryUrl}/${name}/-/${tarballName}`,
        tarballPath: join(denoRegistryDirectory, name, '-', tarballName),
      };
    }),
    cacheKey: computeReleaseInstallCacheKey(shrinkwrap, host, pins),
  };
}

/**
 * Fails, naming `pnpm seed:release-install`, unless the npm cache, the Deno zips and the Deno registry files were
 * seeded for the shrinkwrap and the pins.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedHost} [host] - the machine; defaults to this one.
 * @param {import('@stainlex/monitor').IDenoPins} [pins] - the pins; defaults to `denoPins`.
 * @param {import('../apps/action/tools/toolchain-lockfile.mjs').IToolchainPackageLock} [shrinkwrap] - the published
 *   package's shrinkwrap; defaults to the one built from `pnpm-lock.yaml`.
 * @throws {Error} when a directory is missing or was seeded for other inputs.
 */
export function requireReleaseInstallSeed(repositoryRoot, host, pins, shrinkwrap) {
  const plan = planReleaseInstallSeed(repositoryRoot, host, pins, shrinkwrap);
  for (const directory of [
    plan.npmCacheDirectory,
    plan.denoArchiveDirectory,
    plan.denoRegistryDirectory,
  ]) {
    requireSeeded(directory, plan.cacheKey, seedCommand);
  }
}

/**
 * Refuses bytes whose digest is not the expected one.
 *
 * @param {Buffer} bytes - the downloaded tarball.
 * @param {string} integrity - the expected SRI value, such as `sha512-<base64>`.
 * @param {string} subject - what the bytes are, named in the failure.
 * @throws {Error} naming both integrities when they differ.
 */
export function verifyIntegrity(bytes, integrity, subject) {
  const algorithm = integrity.slice(0, integrity.indexOf('-'));
  const actual = `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}`;
  if (actual !== integrity) {
    throw new Error(
      `${subject} has integrity ${actual}, not the locked ${integrity}. It was not kept.`,
    );
  }
}

/**
 * Names a lock path's package: what follows its last `node_modules/`.
 *
 * @param {string} path - a lock path, such as `node_modules/a/node_modules/@scope/b`.
 * @returns {string} the package name, such as `@scope/b`.
 */
function toPackageName(path) {
  return path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
}

/**
 * Checks every package npm installed against the shrinkwrap, so an npm that took a different version or tarball than
 * the shrinkwrap names (it has no `resolved` field to say where from) fails the seed instead of filling the cache.
 * Packages are matched by name and version, not by path, because npm may nest or hoist them differently.
 *
 * @param {string} projectDirectory - the packed package the shrinkwrapped tree was installed into.
 * @param {import('../apps/action/tools/toolchain-lockfile.mjs').IToolchainPackageLock} shrinkwrap - the published
 *   package's shrinkwrap.
 * @throws {Error} listing every installed package the shrinkwrap does not hold at that version and integrity.
 */
export function verifyInstalledTree(projectDirectory, shrinkwrap) {
  const hiddenLockPath = join(projectDirectory, 'node_modules', '.package-lock.json');
  const installed = JSON.parse(readFileSync(hiddenLockPath, 'utf8')).packages;
  const locked = new Map(
    Object.entries(shrinkwrap.packages)
      .filter(([path]) => path !== '')
      .map(([path, entry]) => [`${toPackageName(path)}@${entry.version}`, entry.integrity]),
  );
  const mismatches = Object.entries(installed)
    .map(([path, entry]) => ({ key: `${toPackageName(path)}@${entry.version}`, entry }))
    .filter(({ key, entry }) => locked.get(key) !== entry.integrity)
    .map(
      ({ key, entry }) =>
        `${key}: installed ${String(entry.integrity)}, locked ${String(locked.get(key) ?? 'nothing at this version')}`,
    );
  if (mismatches.length > 0) {
    throw new Error(
      `npm installed ${String(mismatches.length)} package(s) that differ from the shrinkwrap:\n${mismatches.join('\n')}`,
    );
  }
}

/**
 * Copies a JSON value with every object's keys sorted, so its serialisation does not depend on the source's order.
 *
 * @param {*} value - a parsed JSON value.
 * @returns {*} the same value with sorted keys at every depth.
 */
function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}

/**
 * Reduces a downloaded packument to the locked version, so what is kept is pinned and deterministic: the live
 * document grows with every publish. The kept version carries its manifest as the registry served it, with `dist`
 * cut to the lock's integrity and the kept tarball's path under `.cache/deno-registry/`.
 *
 * @param {Buffer} packument - the packument as downloaded.
 * @param {import('./interfaces/seed-plan.interface.ts').IReleaseInstallRegistryPackage} entry - the locked package.
 * @returns {string} the reduced packument: sorted keys, two-space indent, `
` line endings.
 * @throws {Error} when the packument has no locked version, or its `dist.integrity` is not the lock's.
 */
export function reducePackument(packument, entry) {
  const subject = `The packument of ${entry.name}`;
  const manifest = JSON.parse(packument.toString('utf8')).versions?.[entry.version];
  if (manifest === undefined) {
    throw new Error(`${subject} does not list the locked version ${entry.version}.`);
  }
  if (manifest.dist?.integrity !== entry.integrity) {
    throw new Error(
      `${subject} gives ${entry.version} integrity ${String(manifest.dist?.integrity)}, not the locked ${entry.integrity}.`,
    );
  }
  const tarball = new URL(entry.tarballUrl).pathname.slice(1);
  return `${JSON.stringify(
    sortKeys({
      name: entry.name,
      'dist-tags': { latest: entry.version },
      versions: {
        [entry.version]: { ...manifest, dist: { integrity: entry.integrity, tarball } },
      },
    }),
    null,
    2,
  )}
`;
}

/**
 * Downloads a URL with Node's `fetch`.
 *
 * @param {string} url - what to fetch.
 * @returns {Promise<Buffer>} the body.
 * @throws {Error} on a non-success status.
 */
async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}.`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Writes a file, creating its directory.
 *
 * @param {string} path - the file.
 * @param {Buffer} bytes - its content.
 */
function writeKept(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

/**
 * Runs `npm` through the Node running this script: npm is a `.cmd` shim on Windows, which Node starts only through
 * a shell, and the arguments here hold a path.
 *
 * @param {import('./interfaces/seed-plan.interface.ts').ISeedCommand} step - the npm arguments, directory and
 *   environment; its `command` is ignored.
 * @throws {Error} when npm does not exit 0.
 */
function runNpm({ args, cwd, env }) {
  runStep({ command: process.execPath, args: [findNpmCli(), ...args], cwd, env });
}

/**
 * The dependencies a real run uses.
 *
 * @returns {Omit<import('./interfaces/seed-plan.interface.ts').IReleaseInstallSeedDependencies, 'shrinkwrap'>} the
 *   network, the packer, npm, this machine and the real pins.
 */
function realDependencies() {
  return {
    download: fetchBytes,
    packCli,
    runInstall: runNpm,
    host: currentHost(),
    pins: denoPins,
  };
}

/**
 * Packs the CLI and installs its tarball online into a throwaway project with a fresh npm cache, checks the
 * installed tree against the shrinkwrap, keeps the pinned Deno zips and registry files, and records the key in the
 * three cache directories. The directories are emptied first (`rmSync` removes a link, it never follows one), so a
 * failed re-seed leaves no marker beside a bad cache.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {Partial<import('./interfaces/seed-plan.interface.ts').IReleaseInstallSeedDependencies>} [overrides] -
 *   what to use instead of the real network, packer, npm, machine, pins and shrinkwrap; the spec passes fakes.
 * @returns {Promise<string>} the cache key.
 * @throws {Error} when a download's hash differs from the pin (nothing of it is kept), npm fails, or npm installed
 *   a package the shrinkwrap does not hold.
 */
export async function seedReleaseInstall(repositoryRoot, overrides = {}) {
  const {
    download,
    packCli: pack,
    runInstall,
    host,
    pins,
  } = { ...realDependencies(), ...overrides };
  const shrinkwrap = overrides.shrinkwrap ?? buildReleaseManifest(repositoryRoot).shrinkwrap;
  const plan = planReleaseInstallSeed(repositoryRoot, host, pins, shrinkwrap);
  const directories = [
    plan.npmCacheDirectory,
    plan.denoArchiveDirectory,
    plan.denoRegistryDirectory,
  ];
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
  }
  const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-seed-release-install-'));
  try {
    const packed = await pack(join(scratchDirectory, 'package'));
    runInstall({
      command: 'npm',
      args: [
        'ci',
        '--cache',
        plan.npmCacheDirectory,
        '--registry',
        `${registryUrl}/`,
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
      ],
      cwd: packed.packageDirectory,
    });
    verifyInstalledTree(packed.packageDirectory, shrinkwrap);
  } finally {
    rmSync(scratchDirectory, { recursive: true, force: true });
  }
  for (const archive of plan.archives) {
    const bytes = await download(archive.url);
    verifyDenoArchive(bytes, archive.sha256);
    writeKept(archive.path, bytes);
  }
  for (const entry of plan.registryPackages) {
    const tarball = await download(entry.tarballUrl);
    verifyIntegrity(tarball, entry.integrity, `${entry.name}@${entry.version}`);
    writeKept(entry.tarballPath, tarball);
    writeKept(
      entry.packumentPath,
      Buffer.from(reducePackument(await download(entry.packumentUrl), entry)),
    );
  }
  for (const directory of directories) {
    markSeeded(directory, plan.cacheKey);
  }
  return plan.cacheKey;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
  const cacheKey = await seedReleaseInstall(repositoryRoot);
  console.log(`release install seeded under ${join(repositoryRoot, '.cache')} (key ${cacheKey})`);
}
