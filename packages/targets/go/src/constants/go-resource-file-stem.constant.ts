import { compareOrdinal } from '@stainlex/sdk-model';

import type { IGoResourceFileName } from '../interfaces/i-go-resource-file-name.js';

/**
 * The root-package source file names no resource may take, without `.go`: the runtime's root files
 * and `aliases.go`.
 */
export const reservedGoFileStems: ReadonlySet<string> = new Set([
  'aliases',
  'client',
  'default_http_client',
  'field',
]);

/**
 * The first of `<stem>`, `<stem>_`, `<stem>_2`, `<stem>_3`… that is not taken, as the CLI target
 * names its files (`packages/targets/cli/src/services/cli-command-tree.service.ts`).
 *
 * @param stem - the name wanted.
 * @param isTaken - whether a name is taken.
 * @returns the name.
 */
export const findFreeStem = (stem: string, isTaken: (candidate: string) => boolean): string => {
  let candidate = stem;
  for (let attempt = 1; isTaken(candidate); attempt += 1) {
    candidate = attempt === 1 ? `${stem}_` : `${stem}_${String(attempt)}`;
  }
  return candidate;
};

/**
 * Orders the resources that want one name: the one the config calls by it first, then by config path in
 * code-unit order, so the order of the config never decides.
 */
const compareClaims = (first: IGoResourceFileName, second: IGoResourceFileName): number =>
  first.isOwnName === second.isOwnName
    ? compareOrdinal(first.path, second.path)
    : Number(second.isOwnName) - Number(first.isOwnName);

/**
 * Gives each resource a source file name of its own (M8 task 736): `foo_bar` and `foobar` are two
 * services whose names both lower-case to `foobar`, so `foobar` keeps `foobar.go` and `foo_bar` is
 * written to `foobar_.go`. The rule is the CLI target's, so both name a resource alike.
 *
 * @remarks
 * - The stems are lower case, so two that differ are two files on a case-insensitive file system too.
 * - The names do not depend on the order of the config (`compareClaims`). Adding a resource to a group
 *   that already clashes can still renumber the group.
 * - UNCONFIRMED: no pin shows a clash, so the rule and the suffix are stainlex's own.
 *
 * @param resources - every written resource.
 * @returns each resource's stem, by its config path.
 */
export const resolveResourceFileStems = (
  resources: readonly IGoResourceFileName[],
): Map<string, string> => {
  const taken = new Set<string>();
  return new Map(
    [...resources].sort(compareClaims).map(({ path, stem }): [string, string] => {
      const resolved = findFreeStem(
        stem,
        (candidate) => taken.has(candidate) || reservedGoFileStems.has(candidate),
      );
      taken.add(resolved);
      return [path, resolved];
    }),
  );
};
