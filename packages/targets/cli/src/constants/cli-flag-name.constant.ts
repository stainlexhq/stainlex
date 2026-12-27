import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';

/** The flags `urfave/cli` adds to every command. */
const helpFlagNames: readonly string[] = ['help', 'h'];

/** The flag that caps how many items a paginated command prints (M10 design §3.2). */
export const maxItemsFlagName = 'max-items';

/** The flag that names the file a downloaded response is written to, and its short form (M10 design §3.2). */
export const outputFlagNames = { long: 'output', short: 'o' } as const;

/** The flags a command has beside its method's parameters, by its handler (M10 design §3.2). */
const ownFlagNamesByHandler: Readonly<Record<CliHandlerKind, readonly string[]>> = {
  [CliHandlerKind.plain]: helpFlagNames,
  [CliHandlerKind.paginated]: [...helpFlagNames, maxItemsFlagName],
  [CliHandlerKind.binaryResponse]: [...helpFlagNames, outputFlagNames.long, outputFlagNames.short],
  [CliHandlerKind.streaming]: helpFlagNames,
};

/** What no flag name can hold: white space, and the `=` between a flag and its value. */
const unusableCharactersPattern = /[\s=]+/gu;

/**
 * Lists the flag names a command's parameters may not take.
 *
 * @param handlerKind - the command's handler.
 * @returns the names, without dashes.
 */
export const listOwnFlagNames = (handlerKind: CliHandlerKind): readonly string[] =>
  ownFlagNamesByHandler[handlerKind];

/**
 * Names a flag whose parameter's name has no ASCII letter or digit, so no kebab-case form: the name as
 * the spec writes it (`名前`), else its location. The parameter stays reachable either way (P1).
 *
 * @param name - the parameter's name.
 * @param location - where it is sent.
 * @returns the flag's name, never empty.
 */
export const toUncasedFlagName = (name: string, location: CliFlagLocation): string => {
  const usableName = name.trim().replace(unusableCharactersPattern, '-').replace(/^-+/u, '');
  return usableName === '' ? toLocationPrefix(location) : usableName;
};

/** The word a flag name starts with when its plain name is taken: `path`, `query`, `header` or `body`. */
const toLocationPrefix = (location: CliFlagLocation): string =>
  location === CliFlagLocation.bodyRoot ? CliFlagLocation.body : location;

/**
 * Takes a free flag name for a parameter, so no two flags of a command hide each other: its own name, else
 * with its location before it (`body-id`), else that with the first free number from 2. No pinned CLI
 * has two parameters of one name, so the form is UNCONFIRMED (M10 appendix §B, U-12).
 *
 * @param name - the kebab-case name.
 * @param location - where the parameter is sent.
 * @param usedNames - the command's names so far, which gains the one taken.
 * @returns the name taken.
 */
export const takeFlagName = (
  name: string,
  location: CliFlagLocation,
  usedNames: Set<string>,
): string =>
  takeName(usedNames.has(name) ? `${toLocationPrefix(location)}-${name}` : name, usedNames);

/**
 * Takes a free name for an inner flag, whose prefix already sets it apart from other parameters' flags.
 *
 * @param name - the name, `<outer>.<field>`.
 * @param usedNames - the command's names so far, which gains the one taken.
 * @returns the name, or the name with the first free number from 2.
 */
export const takeName = (name: string, usedNames: Set<string>): string => {
  let candidate = name;
  for (let suffix = 2; usedNames.has(candidate); suffix += 1) {
    candidate = `${name}-${String(suffix)}`;
  }
  usedNames.add(candidate);
  return candidate;
};
