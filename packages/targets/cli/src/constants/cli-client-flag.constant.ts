import {
  type IClientOptionModel,
  type IEnvironmentModel,
  type IResourceModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';

import { toCommandName } from './cli-command-name.constant.js';

/** The flag that picks an environment, for a client with more than one. */
const environmentFlagName = 'environment';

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
  ...model.client.options.map(toClientFlagName),
];

/**
 * Lists the global flags that hold a credential: those of the options a security scheme or a webhook
 * signature reads. No parameter of a command takes one of these names, or a user would send a secret
 * as data by habit (ruling R46).
 *
 * @param model - the SDK model.
 * @returns the flag names, without dashes.
 */
export const listCredentialFlagNames = ({ client, resources }: ISdkModel): string[] => {
  const webhookOptionNames = listWebhookKeyOptionNames(resources);
  return client.options
    .filter(
      ({ name, securitySchemeName }) =>
        securitySchemeName !== null || webhookOptionNames.includes(name),
    )
    .map(toClientFlagName);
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
