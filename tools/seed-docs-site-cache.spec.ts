import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { docsSiteDependencies } from '../packages/targets/docs/src/constants/docs-site-dependencies.constant.ts';
import type { IPackageManifest } from './interfaces/package-manifest.interface.ts';
import type { IDocsSiteWorkspace, IPnpmLockfile } from './interfaces/seed-plan.interface.ts';
import {
  docsSiteSeedCacheKeyInputs,
  planDocsSiteSeed,
  renderDocsSiteManifest,
  renderDocsSiteWorkspace,
} from './seed-docs-site-cache.mjs';
import { seedCacheKeyInputs } from './seed-sdk-store.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const exactVersion = /^\d+\.\d+\.\d+$/u;

describe('docsSiteDependencies', () => {
  it('pins Astro, Starlight and each override to an exact version', () => {
    expect(docsSiteDependencies.astro).toMatch(exactVersion);
    expect(docsSiteDependencies.starlight).toMatch(exactVersion);
    expect(Object.values(docsSiteDependencies.overrides).every((v) => exactVersion.test(v))).toBe(
      true,
    );
  });

  it('holds no sharp', () => {
    expect(JSON.stringify(docsSiteDependencies)).not.toContain('sharp');
  });
});

describe('the docs site seed', () => {
  const plan = planDocsSiteSeed(repositoryRoot, join(repositoryRoot, '..', 'scratch-docs-seed'));
  const manifest = JSON.parse(renderDocsSiteManifest()) as IPackageManifest;
  const lockfile = parse(readFileSync(plan.lockfile, 'utf8')) as IPnpmLockfile;

  it('renders a manifest from the constant with no range and no sharp', () => {
    expect(manifest.dependencies).toEqual({
      '@astrojs/starlight': docsSiteDependencies.starlight,
      astro: docsSiteDependencies.astro,
      ...docsSiteDependencies.guideConversion,
      ...docsSiteDependencies.descriptionRendering,
    });
    expect(plan.packageJson.endsWith('}\n')).toBe(true);
  });

  it('renders the repository supply-chain settings and removes sharp', () => {
    const workspace = parse(renderDocsSiteWorkspace(repositoryRoot)) as IDocsSiteWorkspace;
    const repository = parse(
      readFileSync(join(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8'),
    ) as IDocsSiteWorkspace;
    expect(workspace.minimumReleaseAge).toBe(repository.minimumReleaseAge);
    expect(workspace.trustPolicy).toBe(repository.trustPolicy);
    expect(workspace.overrides).toEqual({ sharp: '-', ...docsSiteDependencies.overrides });
  });

  it('installs frozen to the committed lockfile, outside the repository', () => {
    expect(plan.installCommand.args).toEqual(['install', '--frozen-lockfile']);
    expect(plan.installCommand.cwd).toBe(plan.sitePath);
  });

  it('commits a lockfile whose specifiers and overrides are the rendered files', () => {
    const specifiers = Object.fromEntries(
      Object.entries(lockfile.importers['.']?.dependencies ?? {}).map(([name, locked]) => [
        name,
        locked.specifier,
      ]),
    );
    expect(specifiers).toEqual(manifest.dependencies);
    expect(lockfile.overrides).toEqual({ sharp: '-', ...docsSiteDependencies.overrides });
  });

  it('locks no sharp package', () => {
    expect(Object.keys(lockfile.packages ?? {}).filter((name) => name.includes('sharp'))).toEqual(
      [],
    );
  });

  it('is hashed into the SDK seed cache key CI restores, and each input exists', () => {
    expect(seedCacheKeyInputs).toEqual(expect.arrayContaining([...docsSiteSeedCacheKeyInputs]));
    for (const path of docsSiteSeedCacheKeyInputs) {
      expect(() => readFileSync(join(repositoryRoot, path))).not.toThrow();
    }
  });
});
