import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The file beside an installed `node_modules` that says how many entries npm put into it. */
const installedCountFileName = '.installed-count';

/**
 * Counts the files and folders of an install.
 *
 * @param directory - the folder that holds `node_modules`.
 * @returns the number of entries below `node_modules`; `0` when it is not there.
 */
async function countInstalledEntries(directory: string): Promise<number> {
  const entries = await readdir(join(directory, 'node_modules'), { recursive: true }).catch(
    (): string[] => [],
  );
  return entries.length;
}

/**
 * Records what npm has just installed, so that a later run sees whether something is gone.
 *
 * @param directory - the folder that holds `node_modules`.
 */
export async function recordInstall(directory: string): Promise<void> {
  const count = await countInstalledEntries(directory);
  await writeFile(join(directory, installedCountFileName), `${String(count)}\n`, 'utf8');
}

/**
 * Tells whether a folder still holds everything npm installed into it. A cache cleaner, or a cache that a CI job
 * restored in part, leaves the folder there and takes files out of it (R93).
 *
 * @param directory - the folder that holds `node_modules`.
 * @returns `false` when the folder is not there, has no record, or holds another number of entries than recorded.
 */
export async function isInstallComplete(directory: string): Promise<boolean> {
  const recorded = await readFile(join(directory, installedCountFileName), 'utf8').catch(
    () => null,
  );
  return recorded !== null && Number(recorded) === (await countInstalledEntries(directory));
}
