import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';

import type { ICliNameCollision } from '../interfaces/i-cli-name-collision.js';
import type { ICliNamedMember } from '../interfaces/i-cli-named-member.js';
import {
  toGroupName,
  toMethodConfigPath,
  toResourceConfigPath,
  toTypedCommand,
} from './cli-command-name.constant.js';
import { listCliResources, listCommandMethods } from './cli-written-scope.constant.js';

/** Pairs each member whose name is taken with the first one that took it. */
const findRepeatedNames = (members: readonly ICliNamedMember[]): ICliNameCollision[] => {
  const pathByName = new Map<string, string>();
  return members.flatMap(({ commandName, configPath }) => {
    const firstConfigPath = pathByName.get(commandName);
    if (firstConfigPath === undefined) {
      pathByName.set(commandName, configPath);
      return [];
    }
    return [{ commandName, firstConfigPath, secondConfigPath: configPath }];
  });
};

/** Names a resource's commands, or the root's for an empty path. */
const toNamedCommands = (
  methods: readonly IMethodModel[],
  resourcePath: readonly string[],
): ICliNamedMember[] =>
  methods.map((method) => ({
    commandName: toTypedCommand(resourcePath, method.name),
    configPath: toMethodConfigPath(resourcePath, method),
  }));

/**
 * Lists the commands and groups that would share a name (M10 design §3.1): at the root, among the
 * `$client` commands and the groups; then in each group, among its commands. The one rule the shape
 * finder reports and the command tree guards.
 *
 * @param model - the SDK model.
 * @returns one collision per repeated name, naming the first to take it; a group with no command
 *   takes none.
 */
export const listNameCollisions = (model: ISdkModel): ICliNameCollision[] => {
  const groups = listCliResources(model.resources).filter(
    ({ commandMethods }) => commandMethods.length > 0,
  );
  return [
    ...findRepeatedNames([
      ...toNamedCommands(listCommandMethods(model.client.methods), []),
      ...groups.map(({ resourcePath }) => ({
        commandName: toGroupName(resourcePath),
        configPath: toResourceConfigPath(resourcePath),
      })),
    ]),
    ...groups.flatMap(({ commandMethods, resourcePath }) =>
      findRepeatedNames(toNamedCommands(commandMethods, resourcePath)),
    ),
  ];
};
