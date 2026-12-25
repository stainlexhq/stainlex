import { initialSdkVersion } from '@stainlex/writer-kit';

/** The major version a module path ends in: `/v2` or higher, or `.v1` and so on under `gopkg.in`. */
const pathMajorPattern = /(?:\/v([2-9]|[1-9]\d+)|^gopkg\.in\/.*\.v(\d+))$/u;

/** A whole module version, its leading `v` optional; a branch or `latest` is none. */
const moduleVersionPattern = /^v?(\d+)\.\d+\.\d+(?:[-+].*)?$/u;

/** What marks a version from 2 up of a repository that has no `go.mod` (go.dev/ref/mod). */
const incompatibleSuffix = '+incompatible';

/** The major version a path ends in, or `null` for a path that allows 0 and 1. */
const findPathMajor = (modulePath: string): string | null => {
  const match = pathMajorPattern.exec(modulePath);
  return match === null ? null : (match[1] ?? match[2] ?? null);
};

/**
 * The version a Go SDK is required at before it has a release: every new SDK's first one, with the
 * major version its module path asks for, since Go refuses a `go.mod` where the two differ.
 *
 * @param modulePath - the SDK's module path.
 * @returns for example `v4.0.0-alpha.1` for a path that ends in `/v4`.
 */
export const toFirstSdkVersion = (modulePath: string): string => {
  const major = findPathMajor(modulePath);
  return major === null ? `v${initialSdkVersion}` : `v${major}.0.0-alpha.1`;
};

/**
 * Whether Go accepts a version of a module path (go.dev/ref/mod#major-version-suffixes).
 *
 * @param version - the version, its leading `v` optional.
 * @param modulePath - the module path.
 * @returns whether their major versions agree; `false` for what is no whole version.
 */
export const isVersionOfPath = (version: string, modulePath: string): boolean => {
  const major = moduleVersionPattern.exec(version)?.[1];
  const pathMajor = findPathMajor(modulePath);
  if (major === undefined) {
    return false;
  }
  return pathMajor === null
    ? Number(major) < 2 || version.endsWith(incompatibleSuffix)
    : major === pathMajor;
};

/**
 * Says which versions a module path needs, for a finding.
 *
 * @param modulePath - the module path.
 * @returns for example `a full v4 version such as v4.0.0`.
 */
export const describeVersionsOfPath = (modulePath: string): string => {
  const major = findPathMajor(modulePath);
  return major === null
    ? 'a full v0 or v1 version such as v1.0.0'
    : `a full v${major} version such as v${major}.0.0`;
};
