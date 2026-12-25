import { compareOrdinal } from '@stainlex/sdk-model';

import type { ICliNameClaim } from '../interfaces/i-cli-name-claim.js';

/** Orders two claims: the one whose own name is the claimed one first, then by config path. */
const compareClaims = (left: ICliNameClaim, right: ICliNameClaim): number =>
  left.isOwnName === right.isOwnName
    ? compareOrdinal(left.configPath, right.configPath)
    : Number(right.isOwnName) - Number(left.isOwnName);

/**
 * Gives each claim a name of its own, the same whatever order the config lists them in, so moving a resource
 * never swaps two files or two variables of a generated CLI.
 *
 * @param claims - what needs a name.
 * @param reservedNames - the names none may take.
 * @param toOtherName - the next name to try when the plain one is taken, by how many were tried.
 * @param listTakenNames - every name a taken one uses up: itself alone, by default.
 * @returns each claim's name, by its config path.
 */
export const assignStableNames = (
  claims: readonly ICliNameClaim[],
  reservedNames: readonly string[],
  toOtherName: (name: string, attempt: number) => string,
  listTakenNames: (name: string) => readonly string[] = (name) => [name],
): Map<string, string> => {
  const takenNames = new Set(reservedNames);
  const names = new Map<string, string>();
  for (const { configPath, name } of [...claims].sort(compareClaims)) {
    let candidate = name;
    for (
      let attempt = 1;
      listTakenNames(candidate).some((taken) => takenNames.has(taken));
      attempt += 1
    ) {
      candidate = toOtherName(name, attempt);
    }
    listTakenNames(candidate).forEach((taken) => takenNames.add(taken));
    names.set(configPath, candidate);
  }
  return names;
};
