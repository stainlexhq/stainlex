import {
  type IClientOptionModel,
  type IEnvironmentModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';

import type { ICliClientFlag } from '../interfaces/i-cli-client-flag.js';
import { toCommandName } from './cli-command-name.constant.js';

/**
 * The names the root command's own flags take (M10 design §3.7), with those `urfave/cli` adds to it.
 */
const rootFlagNames: readonly string[] = [
  'debug',
  'base-url',
  'format',
  'format-error',
  'transform',
  'transform-error',
  'raw-output',
  'r',
  'environment',
  'help',
  'h',
  'version',
  'v',
];

/** The `urfave/cli` flag type of each option type that is not text. */
const flagTypes: ReadonlyMap<PrimitiveKind, string> = new Map([
  [PrimitiveKind.integer, 'Int64Flag'],
  [PrimitiveKind.number, 'Float64Flag'],
  [PrimitiveKind.boolean, 'BoolFlag'],
]);

/**
 * Names the global flag of each client option: `api_key` is `api-key` (M10 appendix A.5). An option named
 * like a flag of the root command takes `client-` before it, and one whose name an earlier option has
 * takes a number, since two flags of one name hide each other (UNCONFIRMED: no pinned CLI has either).
 * The one list of these names: what reads an option's flag reads it here.
 *
 * @param model - the SDK model.
 * @returns each option with its flag's name, in the config's order.
 */
export const listClientFlags = ({ client }: ISdkModel): ICliClientFlag[] => {
  const usedNames = new Set(rootFlagNames);
  return client.options.map((option) => {
    const commandName = toCommandName(option.name);
    const flagName = rootFlagNames.includes(commandName) ? `client-${commandName}` : commandName;
    let candidate = flagName;
    for (let suffix = 2; usedNames.has(candidate); suffix += 1) {
      candidate = `${flagName}-${String(suffix)}`;
    }
    usedNames.add(candidate);
    return { flagName: candidate, option };
  });
};

/**
 * The `urfave/cli` flag type that holds a client option's value.
 *
 * @param option - the client option.
 * @returns for example `StringFlag`.
 */
export const toClientFlagType = ({ type }: Pick<IClientOptionModel, 'type'>): string =>
  flagTypes.get(type) ?? 'StringFlag';

/**
 * Lists the environments `--environment` chooses from (M10 design §3.7): those the Go SDK has an
 * option for, which leaves out a URL with a `{variable}`.
 *
 * @param model - the SDK model.
 * @returns the environments, the default first; empty when there is only one, which needs no flag.
 */
export const listSelectableEnvironments = ({ client }: ISdkModel): IEnvironmentModel[] => {
  const written = client.environments.filter(({ baseUrl }) => !baseUrl.includes('{'));
  return written.length > 1 ? written : [];
};
