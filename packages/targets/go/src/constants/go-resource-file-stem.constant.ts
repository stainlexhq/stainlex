import type { IGoReservedFileStems } from '../interfaces/i-go-reserved-file-stems.js';
import type { IGoResourceFileStems } from '../interfaces/i-go-resource-file-stems.js';

/**
 * The root-package file names no resource may take, without `.go`: the runtime's root files and
 * `aliases.go`, and the tests written from the README's examples (`client_test.go`, `usage_test.go`).
 */
export const reservedGoFileStems: IGoReservedFileStems = {
  source: new Set(['aliases', 'client', 'default_http_client', 'field']),
  test: new Set(['client', 'usage']),
};

/** The first of `<stem>`, `<stem>_2`, `<stem>_3`… that is not taken. */
const findFreeStem = (stem: string, isTaken: (candidate: string) => boolean): string => {
  let candidate = stem;
  for (let index = 2; isTaken(candidate); index += 1) {
    candidate = `${stem}_${String(index)}`;
  }
  return candidate;
};

/**
 * Gives each resource file names of its own (M8 task 736): `foo_bar` and `foobar` are two services
 * whose names both lower-case to `foobar`, so the second is written to `foobar_2.go`.
 *
 * @remarks
 * The stems are lower case, so two that differ are two files on a case-insensitive file system too.
 * The first resource keeps its name, and a resource named like a file of the SDK's own moves. A
 * source file keeps its name when only its test's is reserved (`usage.go` beside `usage_2_test.go`).
 * UNCONFIRMED: no pin shows a clash, so the `_<n>` suffix is stainlex's own.
 *
 * @param stems - each resource's own stem, its type prefix lower-cased, in written order.
 * @returns each resource's stems, in the same order.
 */
export const resolveResourceFileStems = (stems: readonly string[]): IGoResourceFileStems[] => {
  const natural = new Set(stems);
  const taken = new Set<string>();
  const sources = stems.map((stem) => {
    const source = findFreeStem(
      stem,
      (candidate) =>
        taken.has(candidate) ||
        reservedGoFileStems.source.has(candidate) ||
        (candidate !== stem && natural.has(candidate)),
    );
    taken.add(source);
    return source;
  });
  return sources.map((source) => {
    if (!reservedGoFileStems.test.has(source)) {
      return { source, test: source };
    }
    const test = findFreeStem(
      source,
      (candidate) => taken.has(candidate) || reservedGoFileStems.test.has(candidate),
    );
    taken.add(test);
    return { source, test };
  });
};
