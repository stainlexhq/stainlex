import type { IDenoCacheLayout } from '../interfaces/i-deno-cache-layout.js';

/**
 * Where `stainlex monitor setup` puts Deno and its script-library cache, under the cache directory (R2).
 *
 * @remarks
 * One copy of the names, read by setup (which writes) and by core's toolchain and environment services (which find
 * what setup wrote), so the two cannot drift. Deno's executable is
 * `<cache>/<toolDirectory>/<denoPins.version>/<platform>-<arch>/<executableName>[.exe]` and its cache is
 * `<cache>/<denoDirectory>`. Core depends on this package, so the names live here and never the other way round.
 */
export const denoCacheLayout: IDenoCacheLayout = {
  toolDirectory: 'deno',
  denoDirectory: 'deno-dir',
  executableName: 'deno',
  seedDirectory: '.cache/deno',
};

/**
 * The `<platform>-<arch>` of the Deno the `aws-lambda` layer ships: the Lambda function runs on Linux x86-64
 * (`monitor setup --platform`, R-21), whatever machine builds the bundle.
 */
export const denoLambdaPlatform = 'linux-x64';

/**
 * The variables every Deno child stainlex starts gets on top of its own (R-18): the update check off, so no Deno run
 * reaches `dl.deno.land` (spike 1110 saw none with stderr piped; a terminal run is UNCONFIRMED, so it is set anyway).
 */
export const denoChildEnvironment: Readonly<Record<string, string>> = {
  DENO_NO_UPDATE_CHECK: '1',
};

/**
 * The hosts the Deno download may be redirected to besides the release URL's own (spike 1110): the pinned asset
 * answers `302` from `github.com` to a signed `release-assets.githubusercontent.com` URL. Any other redirect is
 * refused. UNCONFIRMED: other redirect hosts GitHub may use for other assets or later.
 */
export const denoDownloadHosts: readonly string[] = [
  'github.com',
  'release-assets.githubusercontent.com',
];

/** The registry `deno cache` fetches the script libraries from when no `NPM_CONFIG_REGISTRY` is given. */
export const defaultNpmRegistry = 'https://registry.npmjs.org/';

/** The marker setup writes last into each directory it fills, holding the setup key; a matching one means set up. */
export const denoSetupMarkerName = '.seed-key';

/**
 * The record of the registry the script libraries were cached against, written into the `DENO_DIR` by setup and
 * `tools/seed-deno.mjs` just before the marker. Deno files npm packages under the registry's host, so the script
 * sandbox hands that registry back to Deno; the record travels with the `DENO_DIR` into the Lambda layer and the
 * image. A `DENO_DIR` without one was cached against {@link defaultNpmRegistry}.
 */
export const denoRegistryRecordName = '.npm-registry';

/** The pinned lock's file name, in the scratch directory `deno cache` runs in and in each script run's own. */
export const denoCacheLockFileName = 'deno.lock';

/** The module importing every script library, in the scratch directory `deno cache` runs in. */
export const denoCacheModuleFileName = 'libraries.ts';

/**
 * The `deno cache` arguments that cache the libraries against the pinned lock, refusing any package or integrity it
 * does not already hold (`--frozen`, spike 1110), read by setup and `tools/seed-deno.mjs`.
 */
export const denoCacheArguments: readonly string[] = [
  'cache',
  '--no-config',
  `--lock=${denoCacheLockFileName}`,
  '--frozen',
  denoCacheModuleFileName,
];

/**
 * What Deno says when a frozen run needs a package the lock lacks (spike 1110): on `deno cache`'s stderr, and as the
 * error a script's out-of-lock `import()` rejects with (task 1132 review).
 */
export const denoLockOutOfDateMarker = 'The lockfile is out of date';

/**
 * What Deno prints on stderr when the frozen cache refuses the lock (spike 1110): a tarball whose checksum differs
 * from its locked integrity, a package the lock lacks, and a lock entry whose dependency is missing. Each maps to
 * `Monitor/DenoLibraryMismatch`.
 */
export const denoLibraryRefusalMarkers: readonly string[] = [
  'Tarball checksum did not match',
  denoLockOutOfDateMarker,
  'Failed reading lockfile',
];

/** How long the Deno download may take, in milliseconds: the zip is about 40 MB. */
export const denoDownloadTimeoutMs = 600_000;

/** How long `deno cache` may take, in milliseconds: 15 requests on a first run (spike 1110). */
export const denoCacheTimeoutMs = 600_000;

/** The most characters kept of `deno cache`'s stdout and of its stderr. */
export const denoCacheOutputLimitChars = 65_536;
