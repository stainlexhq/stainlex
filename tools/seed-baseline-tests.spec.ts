import { ok } from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { isReferenceFixture } from '../test/reference/reference-fetcher.ts';
import type { IPackageManifest } from './interfaces/package-manifest.interface.ts';
import type {
  IBaselineTestsEntry,
  IBaselineTestsManifest,
} from './interfaces/seed-plan.interface.ts';
import {
  assertPinnedVersions,
  buildBaselineSeedKey,
  listLockedPackages,
  listSeededBaselines,
  loadBaselineManifest,
  planBaselineTestInstall,
  resolveBaselineSource,
  seedCommand,
  toBaselineTestManifest,
} from './seed-baseline-tests.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/** A pinned `pnpm-lock.yaml` with one root package and one transitive. */
const pnpmLockfile = [
  "lockfileVersion: '9.0'",
  'packages:',
  '  jest@29.7.0:',
  '    resolution: {integrity: sha512-a}',
  "  '@jest/core@29.7.0':",
  '    resolution: {integrity: sha512-b}',
  '',
].join('\n');

/** A pinned `yarn.lock` whose first entry has two specifiers. */
const yarnLockfile = [
  '# yarn lockfile v1',
  '',
  '',
  '"@types/node@*", "@types/node@^20.17.6":',
  '  version "20.19.11"',
  '',
  'jest@^29.4.0:',
  '  version "29.7.0"',
  '',
].join('\n');

/** The baseline's pinned `package.json`: runtime dependencies, the toolchain and the tools left out. */
const baselinePackage: IPackageManifest = {
  name: 'acme',
  dependencies: { dockerode: '^4.0.10' },
  devDependencies: {
    jest: '^29.4.0',
    '@types/dockerode': '^4.0.1',
    eslint: '^9.39.1',
    'tsc-multi': 'https://example.invalid/tsc-multi.tgz',
  },
};

describe('toBaselineTestManifest', () => {
  it('keeps the runtime dependencies, the toolchain and their @types, and drops the rest', () => {
    expect(toBaselineTestManifest(baselinePackage, ['jest'])).toEqual({
      name: 'acme',
      dependencies: { dockerode: '^4.0.10' },
      devDependencies: { jest: '^29.4.0', '@types/dockerode': '^4.0.1' },
    });
  });
});

describe('listLockedPackages', () => {
  it('lists every name@version of a pnpm v9 lockfile', () => {
    expect([...listLockedPackages('pnpm-lock.yaml', pnpmLockfile)].sort()).toEqual([
      '@jest/core@29.7.0',
      'jest@29.7.0',
    ]);
  });

  it('lists every name@version of a yarn v1 lockfile, scoped names included', () => {
    expect([...listLockedPackages('yarn.lock', yarnLockfile)].sort()).toEqual([
      '@types/node@20.19.11',
      'jest@29.7.0',
    ]);
  });
});

describe('the committed seed manifest', () => {
  const manifest: IBaselineTestsManifest = loadBaselineManifest(repositoryRoot);

  it('names each TypeScript parity baseline, whose reference pins one lockfile and jest.config.ts', () => {
    expect(manifest.baselines.map((baseline) => baseline.fixture)).toEqual([
      'anthropic-sdk-typescript-0.85.0',
      'isaacus-typescript-3c85fd30',
      'hypeman-ts-22f83f9d',
      'grid-js-sdk-f876a478',
    ]);
    for (const baseline of manifest.baselines) {
      const reference: unknown = JSON.parse(
        readFileSync(join(repositoryRoot, baseline.referencePath), 'utf8'),
      );
      ok(isReferenceFixture(reference));
      const paths = reference.tests.files.map((file) => file.path);
      expect(paths).toContain('jest.config.ts');
      expect(paths.filter((path) => ['pnpm-lock.yaml', 'yarn.lock'].includes(path))).toHaveLength(
        1,
      );
    }
  });

  it('fetches the Linux x64 binaries beside the current machine and denies the swc install script', () => {
    expect(manifest.supportedArchitectures).toEqual({
      os: ['current', 'linux'],
      cpu: ['current', 'x64'],
      libc: ['current', 'glibc'],
    });
    expect(manifest.deniedBuilds).toContain('@swc/core');
    expect(manifest.trustPolicyExclude).toEqual(['semver@6.3.1', 'undici-types@6.21.0']);
  });

  it('allows the own test imports of the anthropic suite for anthropic alone', () => {
    const testImports = ['@modelcontextprotocol/sdk', 'deep-object-diff', 'zod'];
    expect(manifest.baselines.map((baseline) => baseline.testImports)).toEqual([
      testImports,
      undefined,
      undefined,
      undefined,
    ]);
    expect(manifest.toolchain.filter((name) => testImports.includes(name))).toEqual([]);
  });
});

describe('listSeededBaselines', () => {
  it('leaves out grid, whose pinned lockfile pnpm refuses (D107, controller ruling 2026-12-04), and keeps the rest in order', () => {
    const manifest = loadBaselineManifest(repositoryRoot);

    expect(listSeededBaselines(manifest).map((baseline) => baseline.fixture)).toEqual([
      'anthropic-sdk-typescript-0.85.0',
      'isaacus-typescript-3c85fd30',
      'hypeman-ts-22f83f9d',
    ]);
    expect(
      manifest.baselines.find(({ fixture }) => fixture === 'grid-js-sdk-f876a478')
        ?.unseededBaselines,
    ).toContain('D107');
  });
});

describe('assertPinnedVersions', () => {
  const baseline: IBaselineTestsEntry = {
    fixture: 'acme-ts',
    referencePath: 'test/reference/acme-ts/reference.json',
    cacheRoot: 'test/reference/.cache',
    fetchCommand: 'pnpm reference:fetch acme-ts',
  };
  const source = {
    directory: '/acme',
    lockfileName: 'yarn.lock',
    lockfile: yarnLockfile,
    packageManifest: baselinePackage,
  };

  it('accepts a resolution of locked versions only, ignoring a peer suffix', () => {
    const resolved = [
      "lockfileVersion: '9.0'",
      'packages:',
      '  jest@29.7.0(@types/node@20.19.11):',
      '    resolution: {integrity: sha512-a}',
      "  '@types/node@20.19.11':",
      '    resolution: {integrity: sha512-b}',
      '',
    ].join('\n');
    expect(assertPinnedVersions(baseline, source, resolved)).toEqual([
      '@types/node@20.19.11',
      'jest@29.7.0(@types/node@20.19.11)',
    ]);
  });

  it('refuses a resolution that floated past the pinned lockfile, naming each package', () => {
    const resolved = [
      "lockfileVersion: '9.0'",
      'packages:',
      '  jest@29.7.0:',
      '    resolution: {integrity: sha512-a}',
      '  minimatch@3.1.5:',
      '    resolution: {integrity: sha512-c}',
      '',
    ].join('\n');
    expect(() => assertPinnedVersions(baseline, source, resolved)).toThrow(
      'acme-ts: resolved versions its pinned lockfile does not hold: minimatch@3.1.5',
    );
  });
});

describe('planBaselineTestInstall', () => {
  let root: string;
  const scratch = join(tmpdir(), 'stainlex-baseline-scratch');

  /**
   * Writes a repository with one baseline, pinned to the given lockfile.
   *
   * @param lockfileName - `pnpm-lock.yaml` or `yarn.lock`.
   * @param lockfile - its text.
   * @returns the baseline.
   */
  function writeBaseline(lockfileName: string, lockfile: string): IBaselineTestsEntry {
    const baseline: IBaselineTestsEntry = {
      fixture: 'acme-ts',
      referencePath: 'test/reference/acme-ts/reference.json',
      cacheRoot: 'test/reference/.cache',
      fetchCommand: 'pnpm reference:fetch acme-ts',
    };
    const manifest: IBaselineTestsManifest = {
      toolchain: ['jest'],
      deniedBuilds: ['@swc/core'],
      trustPolicyExclude: ['undici-types@6.21.0'],
      supportedArchitectures: { os: ['current', 'linux'], cpu: ['current'], libc: ['current'] },
      baselines: [baseline],
    };
    mkdirSync(join(root, 'tools/seeds'), { recursive: true });
    mkdirSync(join(root, 'test/reference/acme-ts'), { recursive: true });
    mkdirSync(join(root, 'test/reference/.cache/acme-source'), { recursive: true });
    writeFileSync(
      join(root, 'tools/seeds/typescript-baseline-tests.json'),
      JSON.stringify(manifest),
    );
    writeFileSync(
      join(root, 'pnpm-workspace.yaml'),
      'packages: [a]\nminimumReleaseAge: 10080\ntrustPolicy: no-downgrade\ntrustPolicyExclude: [semver@6.3.1]\nblockExoticSubdeps: true\n',
    );
    const files = [
      { path: lockfileName, sha256: 'a'.repeat(64) },
      { path: 'package.json', sha256: 'b'.repeat(64) },
    ];
    writeFileSync(
      join(root, baseline.referencePath),
      JSON.stringify({ tests: { cacheDirectory: 'acme-source', files } }),
    );
    writeFileSync(join(root, 'test/reference/.cache/acme-source', lockfileName), lockfile);
    writeFileSync(
      join(root, 'test/reference/.cache/acme-source/package.json'),
      JSON.stringify({ ...baselinePackage, pnpm: { overrides: { minimatch: '^9.0.5' } } }),
    );
    return baseline;
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-seed-baseline-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('installs a pnpm-locked baseline from its pinned lockfile and a pruned package.json', () => {
    const plan = planBaselineTestInstall(
      root,
      writeBaseline('pnpm-lock.yaml', pnpmLockfile),
      scratch,
      false,
    );

    expect(plan.files.map((file) => file.path)).toEqual([
      join(scratch, 'package.json'),
      join(scratch, 'pnpm-lock.yaml'),
      join(scratch, 'pnpm-workspace.yaml'),
    ]);
    expect(plan.files[1]?.content).toBe(pnpmLockfile);
    expect(JSON.parse(plan.files[0]?.content ?? '')).toEqual(
      toBaselineTestManifest(baselinePackage, ['jest']),
    );
    expect(plan.resolveCommand).toEqual({
      command: 'pnpm',
      args: ['install', '--lockfile-only', '--ignore-scripts'],
      cwd: scratch,
    });
    expect(plan.installCommand).toEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile', '--ignore-scripts'],
      cwd: scratch,
    });
  });

  it('holds the scratch install to the workspace supply-chain rules and the baseline overrides', () => {
    const plan = planBaselineTestInstall(
      root,
      writeBaseline('pnpm-lock.yaml', pnpmLockfile),
      scratch,
      false,
    );

    expect(parse(plan.files[2]?.content ?? '')).toEqual({
      minimumReleaseAge: 10080,
      trustPolicy: 'no-downgrade',
      trustPolicyExclude: ['semver@6.3.1', 'undici-types@6.21.0'],
      blockExoticSubdeps: true,
      overrides: { minimatch: '^9.0.5' },
      allowBuilds: { '@swc/core': false },
      supportedArchitectures: { os: ['current', 'linux'], cpu: ['current'], libc: ['current'] },
    });
  });

  it('resolves a yarn lockfile with pnpm import, and makes both commands offline when asked', () => {
    const plan = planBaselineTestInstall(
      root,
      writeBaseline('yarn.lock', yarnLockfile),
      scratch,
      true,
    );

    expect(plan.resolveCommand).toEqual({
      command: 'pnpm',
      args: ['import'],
      cwd: scratch,
      env: { pnpm_config_offline: 'true' },
    });
    expect(plan.installCommand).toEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile', '--ignore-scripts', '--offline'],
      cwd: scratch,
    });
  });

  it('names the fetch and seed commands when the lockfile is not cached', () => {
    const baseline = writeBaseline('yarn.lock', yarnLockfile);
    rmSync(join(root, 'test/reference/.cache/acme-source/yarn.lock'));

    expect(() => resolveBaselineSource(root, baseline)).toThrow(
      `Run \`pnpm reference:fetch acme-ts\` and \`${seedCommand}\``,
    );
    expect(seedCommand).toBe('pnpm seed:baseline-tests');
  });

  it('keys the seed by the manifest, the lockfile pin and the machine', () => {
    writeBaseline('pnpm-lock.yaml', pnpmLockfile);
    const linuxKey = buildBaselineSeedKey(root, { platform: 'linux', arch: 'x64' });

    expect(buildBaselineSeedKey(root, { platform: 'win32', arch: 'x64' })).not.toBe(linuxKey);
    writeFileSync(
      join(root, 'test/reference/acme-ts/reference.json'),
      JSON.stringify({
        tests: {
          cacheDirectory: 'acme-source',
          files: [{ path: 'pnpm-lock.yaml', sha256: 'c'.repeat(64) }],
        },
      }),
    );
    expect(buildBaselineSeedKey(root, { platform: 'linux', arch: 'x64' })).not.toBe(linuxKey);
  });
});
