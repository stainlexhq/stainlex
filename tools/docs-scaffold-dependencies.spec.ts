import { describe, expect, it } from 'vitest';

import { DocsDependencyService } from '../packages/targets/docs/src/services/docs-dependency.service.ts';
import { DocsScaffoldFileService } from '../packages/targets/docs/src/services/docs-scaffold-file.service.ts';
import type { IPackageManifestDependencies } from './interfaces/package-manifest-dependencies.interface.ts';
import { renderDocsSiteManifest } from './seed-docs-site-cache.mjs';

/** Reads a manifest's dependencies. */
function dependenciesOf(manifestText: string | undefined): IPackageManifestDependencies {
  const manifest = JSON.parse(manifestText ?? '{}') as IPackageManifestDependencies;
  return { dependencies: manifest.dependencies };
}

describe('the docs scaffold and the offline seed (M20 task 1552)', () => {
  it('install the same packages, so what the e2e specs build is what a user installs', () => {
    const scaffold = new DocsScaffoldFileService(new DocsDependencyService())
      .listFiles('Acme')
      .find(({ path }) => path === 'package.json');

    expect(dependenciesOf(scaffold?.content)).toEqual(dependenciesOf(renderDocsSiteManifest()));
  });
});
