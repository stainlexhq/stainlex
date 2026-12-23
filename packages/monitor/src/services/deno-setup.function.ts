import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IChildProcessOutcome } from '@stainlex/writer-kit';

import {
  defaultNpmRegistry,
  denoLibraryRefusalMarkers,
  denoRegistryRecordName,
  denoSetupMarkerName,
} from '../constants/deno-setup.constant.js';
import { DenoRegistryRecordInvalidException } from '../exceptions/deno-registry-record-invalid.exception.js';
import type { IDenoPins } from '../interfaces/i-deno-pins.js';
import type { IDenoSetupTarget } from '../interfaces/i-deno-setup-target.js';
import type { INpmPackageKey } from '../interfaces/i-npm-package-key.js';

/**
 * Tells whether every directory the setup fills holds a marker with its key.
 *
 * @param target - the directories and the key.
 * @returns `true` when the binary's marker, and the `DENO_DIR`'s unless binary-only, hold the key; a marker that
 *   cannot be read counts as missing.
 */
export async function isSetUp(target: IDenoSetupTarget): Promise<boolean> {
  const directories = [target.binaryDirectory, target.denoDirectory].filter(
    (directory): directory is string => directory !== null,
  );
  const markers = await Promise.all(
    directories.map((directory) =>
      readFile(join(directory, denoSetupMarkerName), 'utf8').catch(() => null),
    ),
  );
  return markers.every((marker) => marker === target.setupKey);
}

/**
 * Finds a directory setup would replace that it did not set up, so it is refused rather than deleted: one that exists,
 * holds no {@link denoSetupMarkerName}, and holds anything but what setup itself puts there (the executable in the
 * binary directory; nothing in the `DENO_DIR`, whose fresh copy is renamed in whole).
 *
 * @param target - the binary directory and the `DENO_DIR`.
 * @returns the first such directory, or `null` when every one is missing, empty, marked, or holds only setup's own
 *   executable (left by an earlier setup that stopped before its marker).
 */
export async function findForeignDirectory(target: IDenoSetupTarget): Promise<string | null> {
  if (await isForeignDirectory(target.binaryDirectory, [basename(target.denoPath)])) {
    return target.binaryDirectory;
  }
  if (target.denoDirectory !== null && (await isForeignDirectory(target.denoDirectory, []))) {
    return target.denoDirectory;
  }
  return null;
}

/**
 * Tells whether setup must refuse to replace a path: it exists and is not a directory setup can vouch for.
 *
 * @param directory - the directory setup would replace.
 * @param ownEntries - the names setup itself writes there before its marker.
 * @returns `false` only for a missing path (`ENOENT`), or a directory that holds the marker or nothing but
 *   `ownEntries`; `true` for any other directory and for a path that cannot be read as one (a regular file,
 *   `ENOTDIR`; no permission, `EACCES`), which `replaceDirectory` would otherwise delete.
 * @remarks
 * `postman setup` (F49) reuses it for the converter directory, whose marker is the same {@link denoSetupMarkerName}.
 */
export async function isForeignDirectory(
  directory: string,
  ownEntries: readonly string[],
): Promise<boolean> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ENOENT');
  }
  return (
    !entries.includes(denoSetupMarkerName) && entries.some((entry) => !ownEntries.includes(entry))
  );
}

/**
 * Writes each filled directory's marker, the last write of a setup, so only a finished setup is trusted. Just before
 * the `DENO_DIR`'s marker it records the registry the libraries were cached against ({@link denoRegistryRecordName}),
 * without credentials ({@link toRegistryRecord}), which the script sandbox reads back.
 *
 * @param target - the directories, the registry and the key.
 * @returns once the binary's marker, and the `DENO_DIR`'s record and marker unless binary-only, are written.
 */
export async function writeMarkers(target: IDenoSetupTarget): Promise<void> {
  await writeFile(join(target.binaryDirectory, denoSetupMarkerName), target.setupKey);
  if (target.denoDirectory !== null) {
    const record = toRegistryRecord(target.npmRegistry);
    await writeFile(join(target.denoDirectory, denoRegistryRecordName), record);
    await writeFile(join(target.denoDirectory, denoSetupMarkerName), target.setupKey);
  }
}

/**
 * Maps a registry to the form `deno cache` fetches the script libraries from, which setup, the seed and the record
 * share: the trailing slash goes on the URL's path, so a query or a fragment stays intact after it.
 *
 * @param registry - `NPM_CONFIG_REGISTRY` as core's `EnvService.resolveNpmRegistry` reads it, or `null` when unset.
 * @returns that registry, or {@link defaultNpmRegistry} for `null`, its path ending in a slash. A text that is not a
 *   URL is returned with a slash appended, unparsed, for setup to refuse as `Monitor/DenoSetupFailed` and the seed to
 *   throw on; mapping never throws.
 */
export function toNpmRegistryUrl(registry: string | null): string {
  const chosen = registry ?? defaultNpmRegistry;
  if (!URL.canParse(chosen)) {
    return chosen.endsWith('/') ? chosen : `${chosen}/`;
  }
  const url = new URL(chosen);
  if (!url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}/`;
  }
  return url.href;
}

/**
 * Names why a registry cannot be used, before anything is fetched: Deno falls back to npm's own registry for one it
 * cannot parse (checked on 2.9.8), so the setting would otherwise be ignored silently (P1). Setup and
 * `tools/seed-deno.mjs` both call this, so they refuse the same values with the same message.
 *
 * @param registry - `NPM_CONFIG_REGISTRY` as core's `EnvService.resolveNpmRegistry` reads it, or `null` when unset.
 * @returns the refusal, naming the value as given, when {@link toNpmRegistryUrl} of it is not an http or https URL
 *   (text that does not parse, a scheme-less `localhost:4873`, which parses with the scheme `localhost:`, or another
 *   scheme); otherwise `null`.
 */
export function findRegistryRefusal(registry: string | null): string | null {
  return isHttpUrl(toNpmRegistryUrl(registry))
    ? null
    : `NPM_CONFIG_REGISTRY ${JSON.stringify(registry)} is not an http or https URL; nothing was fetched.`;
}

/**
 * Refuses setup's registry through {@link findRegistryRefusal}, unless the setup caches no library.
 *
 * @param target - whether the libraries are cached at all.
 * @param registry - the registry as the environment gave it.
 * @returns `Monitor/DenoSetupFailed` with that refusal, or `null` for a usable registry or a binary-only setup, which
 *   reads none.
 */
export function toRegistryRefusal(
  target: IDenoSetupTarget,
  registry: string | null,
): IDiagnostic | null {
  const refusal = target.denoDirectory === null ? null : findRegistryRefusal(registry);
  return refusal === null ? null : toError('Monitor/DenoSetupFailed', refusal);
}

/**
 * Tells whether a text is an absolute http or https URL.
 *
 * @param text - the registry or the record.
 * @returns `true` when it parses and its scheme is `http:` or `https:`.
 */
function isHttpUrl(text: string): boolean {
  return URL.canParse(text) && ['http:', 'https:'].includes(new URL(text).protocol);
}

/**
 * Maps the registry `deno cache` fetched from to what {@link denoRegistryRecordName} holds: no user name, password,
 * query or fragment, so no credential is written into the `DENO_DIR` that the Lambda layer and the image ship. Deno
 * files packages by the registry's host and path only (checked on Deno 2.9.8: a cache filled through
 * `http://user:secret@host/?token=…` is found with `http://host/`), so the record still names the same cache.
 *
 * @param registry - the registry {@link toNpmRegistryUrl} gave, which `deno cache` has already accepted.
 * @returns the scheme, host and path, the path ending in a slash.
 */
export function toRegistryRecord(registry: string): string {
  const url = new URL(registry);
  const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  return `${url.protocol}//${url.host}${path}`;
}

/**
 * Reads the mirror a `DENO_DIR`'s libraries were cached against, from its {@link denoRegistryRecordName}. Deno files
 * npm packages under the registry's host, so a script run offline must name the same registry to find them.
 *
 * @param denoDirectory - the `DENO_DIR`.
 * @returns the recorded registry, or `null` when it is {@link defaultNpmRegistry} or there is no record (a cache from
 *   before the record, taken to be npm's own).
 * @throws the read error when the record exists but cannot be read, and {@link DenoRegistryRecordInvalidException}
 *   when it holds no http or https URL.
 */
export async function readRecordedMirror(denoDirectory: string): Promise<string | null> {
  const recordPath = join(denoDirectory, denoRegistryRecordName);
  let registry: string;
  try {
    registry = (await readFile(recordPath, 'utf8')).trim();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
  if (!isHttpUrl(registry)) {
    throw new DenoRegistryRecordInvalidException(recordPath);
  }
  return registry === defaultNpmRegistry ? null : registry;
}

/**
 * Writes the executable into a temporary directory beside its own, then renames that into place.
 *
 * @param target - the binary directory and the executable's path.
 * @param executable - the executable's bytes, already checked.
 * @returns once the executable is in place, with no marker yet.
 */
export async function placeExecutable(
  target: IDenoSetupTarget,
  executable: Uint8Array,
): Promise<void> {
  await mkdir(dirname(target.binaryDirectory), { recursive: true });
  const temporaryDirectory = await mkdtemp(`${target.binaryDirectory}.tmp-`);
  try {
    const temporaryPath = join(temporaryDirectory, basename(target.denoPath));
    await writeFile(temporaryPath, executable);
    await chmod(temporaryPath, 0o755);
    await replaceDirectory(temporaryDirectory, target.binaryDirectory);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

/**
 * Replaces a directory with another beside it: the old one is removed, then the new one renamed onto its name. Also
 * `postman setup`'s (F49).
 *
 * @param source - the filled directory, on the same volume.
 * @param destination - the directory to replace.
 * @returns once `source` is at `destination`.
 */
export async function replaceDirectory(source: string, destination: string): Promise<void> {
  await rm(destination, { recursive: true, force: true });
  await rename(source, destination);
}

/**
 * Lists the registry URLs a frozen `deno cache` fetches with the full lock (spike 1110): the packument of each
 * library, then the tarball of every package in the lock.
 *
 * @param pins - the libraries and the lock.
 * @param registry - the registry {@link toNpmRegistryUrl} gave, its path ending in a slash.
 * @returns the URLs, in that order, each joined to the registry's path as Deno joins them, so a query or a fragment
 *   on the registry is dropped. UNCONFIRMED for a scoped package, which the pins do not hold.
 */
export function listRegistryUrls(pins: IDenoPins, registry: string): string[] {
  const packuments = Object.keys(pins.lock.specifiers).map(
    (specifier) => new URL(splitPackageKey(specifier.replace(/^npm:/u, '')).name, registry).href,
  );
  const tarballs = Object.keys(pins.lock.npm).map((key) => {
    const { name, version } = splitPackageKey(key);
    const fileName = `${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
    return new URL(`${name}/-/${fileName}`, registry).href;
  });
  return [...packuments, ...tarballs];
}

/**
 * Splits a `name@version` key at its last `@`, so a scoped name keeps its own.
 *
 * @param key - such as `chai@4.3.8` or `@scope/name@1.0.0`.
 * @returns the name and the version.
 */
function splitPackageKey(key: string): INpmPackageKey {
  const at = key.lastIndexOf('@');
  return { name: key.slice(0, at), version: key.slice(at + 1) };
}

/**
 * Reads how `deno cache` ended.
 *
 * @param outcome - the process's exit and output.
 * @returns `null` on exit `0`; `Monitor/DenoLibraryMismatch` when the frozen cache refused the lock (a tarball
 *   checksum, a package the lock lacks, a missing dependency entry); otherwise `Monitor/DenoSetupFailed` naming why
 *   it did not start, its time limit, or its exit and first stderr line.
 */
export function toCacheRefusal(outcome: IChildProcessOutcome): IDiagnostic | null {
  const { spawnError, timedOut, exitCode, signal, stderr } = outcome;
  if (spawnError !== null) {
    return toError('Monitor/DenoSetupFailed', `deno cache did not start: ${spawnError}`);
  }
  if (timedOut) {
    return toError('Monitor/DenoSetupFailed', 'deno cache ran past its time limit.');
  }
  if (exitCode === 0) {
    return null;
  }
  const lines = stderr.split('\n').map((line) => line.trim());
  const refusal = lines.find((line) =>
    denoLibraryRefusalMarkers.some((marker) => line.includes(marker)),
  );
  if (refusal !== undefined) {
    return toError('Monitor/DenoLibraryMismatch', `deno cache refused the pinned lock: ${refusal}`);
  }
  const firstLine = lines.find((line) => line !== '') ?? 'no output';
  return toError(
    'Monitor/DenoSetupFailed',
    `deno cache exited with ${String(exitCode ?? signal)}: ${firstLine}`,
  );
}

/**
 * Builds a setup Error with no location.
 *
 * @param code - one of the four `Monitor/Deno*` codes.
 * @param message - one sentence naming the URL, the hashes or the exit.
 * @returns the diagnostic.
 */
export function toError(code: string, message: string): IDiagnostic {
  return {
    code,
    severity: DiagnosticSeverity.error,
    message,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix: null,
  };
}
