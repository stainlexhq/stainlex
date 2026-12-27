import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { stainlexVersion } from '@stainlex/core';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { buildReleaseManifest } from '../../tools/release-manifest.mjs';
import { releaseDependencyNames } from '../constants/release-package.constant.js';
import type { IPnpmLockfile } from '../interfaces/i-pnpm-lockfile.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const lockfile = parse(readFileSync(`${repositoryRoot}pnpm-lock.yaml`, 'utf8')) as IPnpmLockfile;
const manifest = buildReleaseManifest(repositoryRoot);

/** The version `pnpm-lock.yaml`'s root importer resolves a package to. */
function lockedVersion(name: string): string {
  const importer = lockfile.importers['.'];
  const entry = importer?.devDependencies?.[name] ?? importer?.dependencies?.[name];
  if (entry === undefined) {
    throw new Error(`pnpm-lock.yaml's root importer has no ${name}.`);
  }
  return entry.version.split('(')[0] ?? '';
}

describe('release-manifest', () => {
  it('takes the version from stainlexVersion', () => {
    expect(manifest.packageJson.version).toBe(stainlexVersion);
  });

  it('pins each dependency to the version pnpm-lock.yaml resolves', () => {
    expect(Object.keys(manifest.packageJson.dependencies)).toEqual(
      [...releaseDependencyNames].sort(),
    );
    for (const name of releaseDependencyNames) {
      expect(manifest.packageJson.dependencies[name]).toBe(lockedVersion(name));
    }
  });

  it('names no workspace package', () => {
    const manifestText = JSON.stringify(manifest);
    expect(manifestText).not.toContain('workspace:');
    expect(
      Object.keys(manifest.packageJson.dependencies).some((name) => name.startsWith('@stainlex/')),
    ).toBe(false);
    expect(manifest.packageJson.private).toBeUndefined();
  });

  it('lists only dist, the schema, the licences, the README and the shrinkwrap in files', () => {
    expect(manifest.packageJson.files).toEqual([
      'dist/',
      'schema/',
      'LICENSE',
      'LICENSE-EXCEPTION',
      'README.md',
      'npm-shrinkwrap.json',
    ]);
    expect(manifest.packageJson.bin).toEqual({ stainlex: './dist/stainlex.mjs' });
    expect(manifest.packageJson.publishConfig).toEqual({ provenance: true });
    expect(manifest.packageJson.repository.url).toContain('github.com/stainlexhq/stainlex');
  });

  it('roots the shrinkwrap at @stainlex/cli and stainlexVersion', () => {
    expect(manifest.shrinkwrap.name).toBe('@stainlex/cli');
    expect(manifest.shrinkwrap.version).toBe(stainlexVersion);
    expect(manifest.shrinkwrap.lockfileVersion).toBe(3);
    expect(manifest.shrinkwrap.packages['']?.name).toBe('@stainlex/cli');
    expect(manifest.shrinkwrap.packages['']?.dependencies).toEqual(
      manifest.packageJson.dependencies,
    );
  });

  it('writes a shrinkwrap that resolves every dependency to its locked integrity', () => {
    for (const name of releaseDependencyNames) {
      const entry = manifest.shrinkwrap.packages[`node_modules/${name}`];
      const locked = lockfile.packages[`${name}@${lockedVersion(name)}`];
      expect(entry?.version).toBe(lockedVersion(name));
      expect(entry?.integrity).toBe(locked?.resolution.integrity);
    }
    const text = `${JSON.stringify(manifest.shrinkwrap, null, 2)}\n`;
    expect(text).not.toContain('\r');
    expect(text).toBe(
      `${JSON.stringify(buildReleaseManifest(repositoryRoot).shrinkwrap, null, 2)}\n`,
    );
    const keys = Object.keys(manifest.shrinkwrap.packages);
    expect(keys).toEqual([...keys].sort());
  });

  it('never installs @scarf/scarf', () => {
    // Prism is bundled (release 0.1, task 1106), so its install-time analytics never install (P8).
    expect(Object.keys(manifest.packageJson.dependencies)).not.toContain('@stoplight/prism-cli');
    expect(
      Object.keys(manifest.shrinkwrap.packages).filter((path) =>
        path.endsWith('node_modules/@scarf/scarf'),
      ),
    ).toEqual([]);
  });
});
