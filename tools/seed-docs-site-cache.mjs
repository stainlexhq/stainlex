#!/usr/bin/env node
// Seeds the pnpm store and metadata cache that a generated docs site (F45) installs from, offline.
//
// A docs site installs Astro and Starlight (`docsSiteDependencies`, M20 task 1541). Its e2e specs and the spike
// spec install them with pnpm offline, so this script does once, online, what those installs do: it renders the
// manifest and the pnpm settings from the constant, copies in the committed lockfile and runs
// `pnpm install --frozen-lockfile`. The lockfile is what makes the seed deterministic: the store never holds
// whatever is newest on the seeding day. Regenerate it when the constant changes, with
// `pnpm install --lockfile-only` in a scratch directory holding the rendered files (the frozen install fails
// until it matches).
//
// THIS SCRIPT USES THE NETWORK. It is for CI (and a developer's deliberate, online run), never for a test. It
// uses pnpm's store and cache locations from the environment as pnpm does, so CI points both at one directory
// it caches (`pnpm_config_store_dir`, `pnpm_config_cache_dir`) and the test run reads the same two variables.
// The metadata goes to a folder beside that cache, as every install frozen to a lockfile (`tools/lib/seed-release-age.mjs`).
//
// Usage: node tools/seed-docs-site-cache.mjs

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parse } from 'yaml';

import { EnvService } from '@stainlex/core';

import { docsSiteDependencies } from '../packages/targets/docs/src/constants/docs-site-dependencies.constant.ts';
import { installScriptsOff, resolveFrozenCacheEnvironment } from './lib/seed-release-age.mjs';

/**
 * The files whose content decides what the seed holds: the constant and the committed lockfile. CI hashes
 * exactly these for its cache key, and the spec asserts the workflow still does.
 */
export const docsSiteSeedCacheKeyInputs = [
  'packages/targets/docs/src/constants/docs-site-dependencies.constant.ts',
  'tools/seeds/docs-site-pnpm-lock.yaml',
];

/**
 * Renders the `package.json` of the seeded site: Astro, Starlight and the guide conversion and description rendering stacks, each at its exact version.
 *
 * @returns the manifest text, LF-terminated.
 */
export function renderDocsSiteManifest() {
  const manifest = {
    name: 'stainlex-docs-site-seed',
    version: '0.0.0',
    private: true,
    type: 'module',
    dependencies: Object.fromEntries(
      Object.entries({
        '@astrojs/starlight': docsSiteDependencies.starlight,
        astro: docsSiteDependencies.astro,
        ...docsSiteDependencies.guideConversion,
        ...docsSiteDependencies.descriptionRendering,
        ...docsSiteDependencies.mdxRendering,
      }).sort(([left], [right]) => left.localeCompare(right)),
    ),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Renders the `pnpm-workspace.yaml` of the seeded site, so the site is its own pnpm root outside the checkout.
 *
 * @remarks
 * The two supply-chain settings are the repository's own, read from its `pnpm-workspace.yaml`, so the site holds
 * the same release-age and trust rules. It has no overrides: the seed holds what a user's own install of the
 * scaffold asks for.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @returns {string} the workspace file text, LF-terminated.
 */
export function renderDocsSiteWorkspace(repositoryRoot) {
  const repositorySettings = parse(
    readFileSync(join(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8'),
  );
  return [
    `minimumReleaseAge: ${String(repositorySettings.minimumReleaseAge)}`,
    `trustPolicy: ${String(repositorySettings.trustPolicy)}`,
    '',
  ].join('\n');
}

/**
 * Plans the seed without running it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} sitePath - the directory outside the checkout where the site's dependencies are installed.
 * @returns {{
 *   sitePath: string,
 *   packageJson: string,
 *   workspaceYaml: string,
 *   lockfile: string,
 *   installCommand: { command: string, args: string[], cwd: string },
 * }} the plan: where it installs, the two rendered files, the committed lockfile and the install command.
 */
export function planDocsSiteSeed(repositoryRoot, sitePath) {
  return {
    sitePath,
    packageJson: renderDocsSiteManifest(),
    workspaceYaml: renderDocsSiteWorkspace(repositoryRoot),
    lockfile: join(repositoryRoot, 'tools/seeds/docs-site-pnpm-lock.yaml'),
    installCommand: { command: 'pnpm', args: ['install', '--frozen-lockfile'], cwd: sitePath },
  };
}

/**
 * Writes the plan's rendered files and the committed lockfile into the plan's site directory.
 *
 * @param {ReturnType<typeof planDocsSiteSeed>} plan - the plan.
 */
export function writeDocsSiteInstallFiles(plan) {
  mkdirSync(plan.sitePath, { recursive: true });
  writeFileSync(join(plan.sitePath, 'package.json'), plan.packageJson);
  writeFileSync(join(plan.sitePath, 'pnpm-workspace.yaml'), plan.workspaceYaml);
  copyFileSync(plan.lockfile, join(plan.sitePath, 'pnpm-lock.yaml'));
}

/**
 * Installs the docs site's dependencies online into pnpm's store and metadata cache.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @throws {Error} when the install does not exit 0.
 */
export function seedDocsSiteCache(repositoryRoot) {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-seed-'));
  try {
    const plan = planDocsSiteSeed(repositoryRoot, join(scratchRoot, 'site'));
    writeDocsSiteInstallFiles(plan);
    const { command, args, cwd } = plan.installCommand;
    const environment = new EnvService().resolveProcessEnvironment();
    // `shell` on Windows only: there pnpm is `pnpm.cmd`, which spawn cannot start without one.
    const outcome = spawnSync(command, args, {
      cwd,
      stdio: 'inherit',
      env: { ...environment, ...resolveFrozenCacheEnvironment(environment), ...installScriptsOff },
      shell: process.platform === 'win32',
    });
    if (outcome.status !== 0) {
      throw new Error(`seed step failed (${String(outcome.status)}): ${command} ${args.join(' ')}`);
    }
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDocsSiteCache(fileURLToPath(new URL('..', import.meta.url)));
}
