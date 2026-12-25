import {
  type IClientOptionModel,
  type IEnvironmentModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';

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
 * Names the global flag of a client option: `api_key` is `api-key` (M10 appendix A.5). An option named
 * like a flag of the root command takes `client-` before it, since two flags of one name hide each
 * other (UNCONFIRMED: no pinned CLI has such an option).
 *
 * @param option - the client option.
 * @returns the flag's name, without its dashes.
 */
export const toClientFlagName = ({ name }: Pick<IClientOptionModel, 'name'>): string => {
  const flagName = toCommandName(name);
  return rootFlagNames.includes(flagName) ? `client-${flagName}` : flagName;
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
