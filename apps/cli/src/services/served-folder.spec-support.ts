import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Reads a file as a web server over a folder does.
 *
 * @remarks
 * It follows the address through the names that each folder has, so no address leads out of the first one. It lists only the
 * folders on the way, since a publish may write and delete elsewhere meanwhile.
 *
 * @param root - the folder.
 * @param key - the path in the address, without its first `/`: a file, or a folder with an `index.html`.
 * @returns the bytes; `null` when the folder has no such file.
 */
export async function readServedFile(root: string, key: string): Promise<Buffer | null> {
  let path = root;
  for (const step of key.split('/').filter((name) => name !== '')) {
    const names = await readdir(path).catch(() => []);
    const name = names.find((one) => one === step);
    if (name === undefined) return null;
    path = join(path, name);
  }
  return readFile(path)
    .catch(() => readFile(join(path, 'index.html')))
    .catch(() => null);
}
