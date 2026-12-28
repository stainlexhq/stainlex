/** The major version of a Go or npm version: `4` of `v4.46.0` or `4.46.0`. */
const majorVersionPattern = /^v?(\d+)\./u;

/** A module path that already ends in its major version. */
const majorSuffixPattern = /\/v\d+$/u;

/** The first major version whose module path carries it (go.dev/ref/mod#major-version-suffixes). */
const firstSuffixedMajor = 2;

/**
 * Writes a Go module's path for one of its versions: with `/vN` from major version 2 on, which Go requires.
 *
 * @remarks
 * The one place that decides it for a generated CLI: `build` writes the path of the version it is given, and the release
 * moves the CLI to the path of the version it publishes (ruling R42, M10 task 833), so a version never has two paths.
 *
 * @param modulePath - the path the config gives.
 * @param version - the module's own version, its leading `v` optional.
 * @returns the path; as given when it already ends in a major version.
 */
export const toVersionedGoModulePath = (modulePath: string, version: string): string => {
  const major = Number(majorVersionPattern.exec(version)?.[1] ?? 0);
  return major < firstSuffixedMajor || majorSuffixPattern.test(modulePath)
    ? modulePath
    : `${modulePath}/v${String(major)}`;
};
