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

/**
 * Whether a CLI that declares a Go version builds: it is `minimumCliGoVersion` or later. `1.24` is
 * `1.24.0`, which is lower.
 *
 * @param version - the version, as `go_language_version` writes it.
 * @returns whether it is; `false` for what is no Go version.
 */
export const isGoVersionSupported = (version: string): boolean => {
  const parts = parseGoVersion(version);
  const minimum = parseGoVersion(minimumCliGoVersion) ?? [];
  const difference = parts
    ?.map((part, index) => part - (minimum[index] ?? 0))
    .find((partDifference) => partDifference !== 0);
  return parts !== null && (difference ?? 0) >= 0;
};
