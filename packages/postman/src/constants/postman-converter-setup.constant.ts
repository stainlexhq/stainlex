import { fileURLToPath } from 'node:url';

import { denoSetupMarkerName } from '@stainlex/monitor';

/** The npm package `stainlex postman setup` installs: Postman's OpenAPI converter (F49, D161). */
export const postmanConverterPackageName = 'openapi-to-postmanv2';

/**
 * The pinned converter version (PC-17, D162): the one `packages/postman/converter/package.json` depends on, which its
 * spec keeps equal, and the last segment of the default converter directory.
 */
export const postmanConverterVersion = '6.4.6';

/**
 * The folder, under the stainlex cache directory, that holds one directory per pinned converter version:
 * `<cache>/<postmanConverterCacheFolder>/<postmanConverterVersion>` unless `STAINLEX_POSTMAN_CONVERTER_DIR` names
 * another (design §2.5). Core's `EnvService` reads it, so setup writes where `generate` reads.
 */
export const postmanConverterCacheFolder = 'postman-converter';

/**
 * The directory holding the pinned `package.json` and `package-lock.json` setup copies:
 * `packages/postman/converter/`, from `src/constants/` or `dist/constants/`. The CLI ships it in its asset tree
 * (`tools/lib/ship-assets.mjs`, `postmanConverterWorkspacePath`), whose bundle rewrites `import.meta.url` to match.
 */
export const pinnedConverterDirectory = fileURLToPath(new URL('../../converter/', import.meta.url));

/**
 * The seeded converter's directory, relative to the repository root: `pnpm seed:postman` installs the pinned
 * converter there for specs and CI, in the layout and with the marker `stainlex postman setup` writes.
 */
export const seededConverterCachePath = '.cache/postman-converter';

/** The two pinned files setup copies into the fresh install directory, in that order. */
export const pinnedConverterFileNames: readonly string[] = ['package.json', 'package-lock.json'];

/** The pinned lock's file name, whose SHA-256 is the setup key the marker holds. */
export const pinnedConverterLockFileName = 'package-lock.json';

/**
 * The marker setup writes last into the converter directory, holding the SHA-256 of the pinned lock; a matching one
 * means set up. It is monitor's setup marker, the name the offline seeds write too (`tools/lib/seed-cache.mjs`'s
 * `KEY_MARKER`), because setup reuses monitor's `isForeignDirectory`, which looks for exactly that name.
 */
export const postmanConverterMarkerName = denoSetupMarkerName;

/** What `npm ci` puts in the install directory besides the two pinned files, before the marker. */
export const npmInstallDirectoryName = 'node_modules';

/**
 * The `npm ci` arguments (D163, PC-19, spike 1400): from the lock only, no install script, no audit or funding
 * request, no dev dependency, and no update check (npm's one extra `GET /npm` otherwise).
 */
export const npmCiArguments: readonly string[] = [
  'ci',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
  '--omit=dev',
  '--update-notifier=false',
];

/**
 * The npm arguments that print the registry `npm ci` will fetch from, read before it runs so setup announces it (design
 * §2.5): local, no request. npm resolves it as `npm ci` does, from `NPM_CONFIG_REGISTRY` in any case, the user's and
 * global `.npmrc`, then its default.
 */
export const npmRegistryQueryArguments: readonly string[] = [
  'config',
  'get',
  'registry',
  '--update-notifier=false',
];

/** How long `npm ci` may take, in milliseconds: about 12 s cold for 85 tarballs (spike 1400). */
export const npmCiTimeoutMs = 600_000;

/** The most characters kept of `npm ci`'s stdout and of its stderr. */
export const npmCiOutputLimitChars = 65_536;
