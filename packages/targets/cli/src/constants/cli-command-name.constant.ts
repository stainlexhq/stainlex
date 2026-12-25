import { type IMethodModel, toPropertySnakeName } from '@stainlex/sdk-model';

/** What joins a sub-resource's name to its parent's: `providers:catalog` (M10 appendix A.7). */
const groupNameSeparator = ':';

/**
 * Writes a config name as a command name: `list_members` and `listMembers` are both `list-members`
 * (M10 design §3.1).
 *
 * @param name - a resource's or method's config name.
 * @returns the kebab-case name.
 */
export const toCommandName = (name: string): string =>
  toPropertySnakeName(name).replaceAll('_', '-');

/**
 * Names a resource's command group: its path in kebab case, joined with `:` (M10 appendix A.7).
 *
 * @param resourcePath - the config names that reach the resource, from the top-level one down.
 * @returns the group's name, for example `accounts:card-programs`.
 */
export const toGroupName = (resourcePath: readonly string[]): string =>
  resourcePath.map(toCommandName).join(groupNameSeparator);

/**
 * Names a command as the user types it, for a finding: `accounts list-members`, or the command alone
 * for a `$client` method.
 *
 * @param resourcePath - the config names that reach its resource; empty for `$client`.
 * @param methodName - the method's config name.
 * @returns the words after the binary's name.
 */
export const toTypedCommand = (resourcePath: readonly string[], methodName: string): string =>
  [toGroupName(resourcePath), toCommandName(methodName)].filter((part) => part !== '').join(' ');

/**
 * The config path of a resource.
 *
 * @param resourcePath - the config names that reach it; empty for `$client`.
 * @returns for example `resources.accounts.subresources.cards`.
 */
export const toResourceConfigPath = (resourcePath: readonly string[]): string =>
  `resources.${resourcePath.length === 0 ? '$client' : resourcePath.join('.subresources.')}`;

/**
 * The config path of a method: its own key, else where the key would be, for a method an operation
 * declares with `x-stainless-method`.
 *
 * @param resourcePath - the config names that reach its resource; empty for `$client`.
 * @param method - the method.
 * @returns for example `resources.accounts.methods.list`.
 */
export const toMethodConfigPath = (
  resourcePath: readonly string[],
  { configKeyPath, name }: Pick<IMethodModel, 'configKeyPath' | 'name'>,
): string => configKeyPath ?? `${toResourceConfigPath(resourcePath)}.methods.${name}`;
