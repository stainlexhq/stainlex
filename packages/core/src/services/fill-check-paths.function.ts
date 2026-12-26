import {
  checkConfigDirectoryToken,
  checkedSdkPathToken,
  type IToolCommand,
} from '@stainlex/writer-kit';

import type { ICheckPaths } from '../interfaces/i-check-paths.js';

/**
 * Writes the folders of one run where a check command names them (M10 task 815).
 *
 * @param command - the command, as the target's writer declares it.
 * @param paths - the run's folders.
 * @returns the command to run.
 */
export function fillCheckPaths<TCommand extends IToolCommand>(
  command: TCommand,
  { configDirectory, sdkPath }: ICheckPaths,
): TCommand {
  const fill = (text: string): string =>
    text
      .replaceAll(checkedSdkPathToken, () => sdkPath)
      .replaceAll(checkConfigDirectoryToken, () => configDirectory);
  return {
    ...command,
    args: command.args.map(fill),
    ...(command.env === undefined
      ? {}
      : { env: command.env.map(({ name, value }) => ({ name, value: fill(value) })) }),
  };
}
