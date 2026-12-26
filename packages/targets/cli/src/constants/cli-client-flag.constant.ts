import {
  type IClientOptionModel,
  type IEnvironmentModel,
  type IResourceModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';

import type { ICliClientFlag } from '../interfaces/i-cli-client-flag.js';
import { toCommandName } from './cli-command-name.constant.js';

/** The flag that picks an environment, for a client with more than one. */
export const environmentFlagName = 'environment';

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
  environmentFlagName,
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

/** The root command's flags that only it takes, or that every command has, so no parameter hides them. */
const unhiddenFlagNames: readonly string[] = ['help', 'h', 'version', 'v'];

/**
 * Lists the global flags a command takes too, which a parameter of the same name hides from it (ruling
 * R46).
 *
 * @param model - the SDK model.
 * @returns the flag names, without dashes.
 */
export const listGlobalFlagNames = (model: ISdkModel): string[] => [
  ...rootFlagNames.filter(
    (name) =>
      !unhiddenFlagNames.includes(name) &&
      (name !== environmentFlagName || listSelectableEnvironments(model).length > 0),
  ),
  ...listClientFlags(model).map(({ flagName }) => flagName),
];

/**
 * Lists the global flags that hold a credential: those of the options a security scheme or a webhook
 * signature reads. No parameter of a command takes one of these names, or a user would send a secret
 * as data by habit (ruling R46).
 *
 * @param model - the SDK model.
 * @returns the flag names, without dashes.
 */
export const listCredentialFlagNames = (model: ISdkModel): string[] => {
  const webhookOptionNames = listWebhookKeyOptionNames(model.resources);
  return listClientFlags(model)
    .filter(
      ({ option: { name, securitySchemeName } }) =>
        securitySchemeName !== null || webhookOptionNames.includes(name),
    )
    .map(({ flagName }) => flagName);
};

/** The options that hold a webhook's signing key, in every resource. */
const listWebhookKeyOptionNames = (resources: readonly IResourceModel[]): string[] =>
  resources.flatMap(({ subresources, webhookUnwrapMethods }) => [
    ...webhookUnwrapMethods.flatMap(({ key }) => key?.optionName ?? []),
    ...listWebhookKeyOptionNames(subresources),
  ]);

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
