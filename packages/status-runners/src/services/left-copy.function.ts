import { readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/** What the name of a folder for an unfinished copy has between the database's own and its random end. */
export const copyFolderMark = '-backup-';

/** From which age on a folder belongs to nobody any more: no copy takes that long. */
const leftAfterMs = 60 * 60_000;

/**
 * Deletes what a process that was killed left of its copies of the database: they fill the disk, and hold what the database
 * holds (F50, design part 3 §16.2).
 *
 * @param databasePath - the database file.
 * @param ownFolder - the folder of the copy that is about to be made; it is new, so its time is now.
 */
export async function deleteLeftCopies(databasePath: string, ownFolder: string): Promise<void> {
  const folder = dirname(databasePath);
  const nameStart = `${basename(databasePath)}${copyFolderMark}`;
  const { mtimeMs: nowMs } = await stat(ownFolder);
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    if (!name.startsWith(nameStart)) continue;
    const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: nowMs }));
    if (nowMs - mtimeMs > leftAfterMs) await rm(path, { recursive: true, force: true });
  }
}
