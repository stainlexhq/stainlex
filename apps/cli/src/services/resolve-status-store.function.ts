import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { statusDefaultConfigPath } from '../constants/status-command-defaults.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusStoreChoice } from '../interfaces/i-status-store-choice.js';

/**
 * Finds out which store a command without the admin writes to (F50, design part 1 §5.4).
 *
 * @remarks
 * Of `status.yml` it reads `publishTo` alone, so that nothing else in the file can stop an incident from being published.
 *
 * @param storeAddress - `--store` as typed, which needs no file.
 * @param configPath - `--config` as typed; without it `status.yml` in the run's directory.
 * @param commandRun - the run, whose directory relative paths are resolved against.
 * @returns the store.
 * @throws {StatusFileUnusableException} when neither names one.
 */
export async function resolveStatusStore(
  storeAddress: string | undefined,
  configPath: string | undefined,
  { startDirectory, stainlexCore }: ICommandRun,
): Promise<IStatusStoreChoice> {
  if (storeAddress !== undefined) {
    return { storeAddress, directory: startDirectory, storeArguments: ['--store', storeAddress] };
  }
  const { storeMissing } = statusCommandWords.refusals;
  const path = resolve(startDirectory, configPath ?? statusDefaultConfigPath);
  const bytes = await readFile(path).catch(() => null);
  if (bytes === null) {
    throw new StatusFileUnusableException(
      path,
      `There is no file that can be read there. ${storeMissing}`,
    );
  }
  const { diagnostics, publishTo } = (
    await stainlexCore.loadStatus()
  ).statusConfigService.readPublishTo({
    path,
    bytes,
  });
  if (publishTo === null) {
    const faults = diagnostics.map(({ message }) => message);
    throw new StatusFileUnusableException(path, [...faults, storeMissing].join(' '));
  }
  return {
    storeAddress: publishTo,
    directory: dirname(path),
    storeArguments: configPath === undefined ? [] : ['--config', configPath],
  };
}
