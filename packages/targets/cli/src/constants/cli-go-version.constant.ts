/**
 * The oldest Go version a generated CLI builds with, and the `go` directive it declares by default (ruling
 * R45): `github.com/urfave/cli-docs/v3` v3.1.0, which the man page is written with (D202), declares
 * `go 1.24.4`, the highest of the CLI's modules. A module that declares a lower version than one it
 * requires does not build under `-mod=readonly`, which the release runs in. A refresh of the pinned
 * modules checks this version again.
 */
export const minimumCliGoVersion = '1.24.4';

/** A Go language version: its major, its minor, and its patch when it names one. */
const goVersionPattern = /^(\d+)\.(\d+)(?:\.(\d+))?/u;

/** The parts of a Go version, a missing patch as 0; `null` for what is no Go version. */
const parseGoVersion = (version: string): number[] | null =>
  goVersionPattern
    .exec(version)
    ?.slice(1)
    .map((part: string | undefined) => Number(part ?? 0)) ?? null;

/** How two Go versions compare: above 0 when the first is later. */
const compareGoVersions = (first: readonly number[], second: readonly number[]): number =>
  first.map((part, index) => part - (second[index] ?? 0)).find((difference) => difference !== 0) ??
  0;

/**
 * Whether a Go version is lower than another. `1.24` is `1.24.0`.
 *
 * @param version - a version, as `go_language_version` writes it.
 * @param other - the version to compare it with.
 * @returns whether it is; `false` when either is no Go version.
 */
export const isGoVersionBelow = (version: string, other: string): boolean => {
  const parts = parseGoVersion(version);
  const otherParts = parseGoVersion(other);
  return parts !== null && otherParts !== null && compareGoVersions(parts, otherParts) < 0;
};

/**
 * The `go` directive of a CLI whose config names none: `minimumCliGoVersion`, or the Go SDK's when that is
 * later, since Go refuses a module that declares a lower version than one it requires.
 *
 * @param sdkGoVersion - the Go SDK's `go` directive.
 * @returns the version.
 */
export const toDefaultCliGoVersion = (sdkGoVersion: string): string =>
  isGoVersionBelow(minimumCliGoVersion, sdkGoVersion) ? sdkGoVersion : minimumCliGoVersion;

/**
 * Whether a CLI that declares a Go version builds: it is `minimumCliGoVersion` or later. `1.24` is
 * `1.24.0`, which is lower.
 *
 * @param version - the version, as `go_language_version` writes it.
 * @returns whether it is; `false` for what is no Go version.
 */
export const isGoVersionSupported = (version: string): boolean =>
  parseGoVersion(version) !== null && !isGoVersionBelow(version, minimumCliGoVersion);
