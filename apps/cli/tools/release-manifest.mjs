// Builds the published `@stainlex/cli`'s `package.json` and `npm-shrinkwrap.json` (release 0.1, R1.6, D-3,
// D-4, task 1105). The workspace's `apps/cli/package.json` stays private and is never published; the
// version is `stainlexVersion`, the one source every reader of the version uses.
//
// The dependencies are `releaseDependencyNames`, each at the version `pnpm-lock.yaml` resolves, and the
// shrinkwrap pins their whole tree to the locked versions and integrities, by the action's
// `buildToolchainProject`, so npm users install what stainlex is tested with. It is deterministic: the
// keys are sorted, nothing carries a timestamp, and the caller writes it with `\n` line endings.
//
// npm honours the shrinkwrap only for an install from a registry: it learns a dependency has one from
// the packument's `_hasShrinkwrap`, which registry.npmjs.org sets at publish when the tarball holds the
// file, and npm never sets it itself. `npm install <local tarball>`, with or without `-g`, resolves the
// tree afresh, so any test of what users get installs through a registry (`release-shrinkwrap.install.spec.ts`).
//
// No runtime import of a workspace package: this file loads `stainlexVersion` and the release constants
// as source with Node's type stripping, before anything is built.

import { buildToolchainProject } from '../../action/tools/toolchain-lockfile.mjs';
import {
  releaseBinName,
  releaseDependencyNames,
  releaseDescription,
  releaseKeywords,
  releasePackageName,
} from '../src/constants/release-package.constant.ts';
import { stainlexVersion } from '../../../packages/core/src/constants/stainlex-version.constant.ts';

/** The repository's URL, in the case npm's provenance check compares it in. */
const repositoryUrl = 'https://github.com/stainlexhq/stainlex';

/** What the package ships: the bundle, the config schema, the licences, the README and the shrinkwrap (npm does not always include the shrinkwrap by name). */
const releaseFiles = [
  'dist/',
  'schema/',
  'LICENSE',
  'LICENSE-EXCEPTION',
  'README.md',
  'npm-shrinkwrap.json',
];

/**
 * Copies a value with every object's keys in sorted order, so its serialisation is byte-stable.
 *
 * @param {unknown} value a JSON value
 * @returns {unknown} the same value, key-sorted at every depth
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
 * Builds the published package's manifest and shrinkwrap.
 *
 * @param {string} repositoryRoot the repository root
 * @returns {import('./release-manifest.mjs').IReleaseManifest} the `package.json` and the key-sorted
 *   `npm-shrinkwrap.json` contents
 * @throws {Error} when `pnpm-lock.yaml` cannot pin a release dependency
 */
export function buildReleaseManifest(repositoryRoot) {
  const { packageJson, packageLock } = buildToolchainProject(repositoryRoot, {
    name: releasePackageName,
    version: stainlexVersion,
    isPrivate: false,
    packageNames: [...releaseDependencyNames].sort(),
  });
  return {
    packageJson: {
      name: releasePackageName,
      version: stainlexVersion,
      description: releaseDescription,
      license: 'AGPL-3.0-or-later',
      type: 'module',
      bin: { [releaseBinName]: './dist/stainlex.mjs' },
      engines: { node: '>=24.18' },
      repository: { type: 'git', url: `git+${repositoryUrl}.git` },
      homepage: `${repositoryUrl}#readme`,
      bugs: { url: `${repositoryUrl}/issues` },
      keywords: releaseKeywords,
      files: releaseFiles,
      publishConfig: { provenance: true },
      dependencies: packageJson.dependencies,
    },
    shrinkwrap: sortKeys(packageLock),
  };
}
