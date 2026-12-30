import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { EnvService } from '@stainlex/core';

import { statusDefaultConfigPath } from '../constants/status-command-defaults.constant.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { ILoadedStatusFile } from '../interfaces/i-loaded-status-file.js';

/**
 * Reads `status.yml` for a command on the host (F50, design appendix §B).
 *
 * @param configPath - `--config` as typed; without it `status.yml` in the run's directory.
 * @param commandRun - the run, whose directory a relative path is resolved against.
 * @returns the file's path, the parts that are right and every fault.
 * @throws {StatusFileUnusableException} when there is no file that can be read.
 */
export async function loadStatusFile(
  configPath: string | undefined,
  { startDirectory, stainlexCore }: ICommandRun,
): Promise<ILoadedStatusFile> {
  const path = resolve(startDirectory, configPath ?? statusDefaultConfigPath);
  const bytes = await readFile(path).catch(() => null);
  if (bytes === null) {
    throw new StatusFileUnusableException(
      path,
      'There is no file that can be read there. Name your status.yml with --config.',
    );
  }
  const directory = dirname(path);
  const environment = new EnvService().resolveProcessEnvironment();
  const load = (await stainlexCore.loadStatus()).statusConfigService.load({
    path,
    bytes,
    directory,
    environment,
  });
  return { ...load, path, directory };
}
