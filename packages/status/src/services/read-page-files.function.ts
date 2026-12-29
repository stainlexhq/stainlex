import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IReadPageFiles } from '../interfaces/i-read-page-files.js';
import { hashBytes } from './hash-bytes.function.js';

/** How many files are read at a time. */
const batchSize = 8;

/**
 * Reads files from where a page is published.
 *
 * @param source - the public address or the store.
 * @param keys - the files, all of which must be there.
 * @param isGenuine - tells whether a file is the published one. A CDN may send an error page as if all were well.
 * @returns the files, and the keys of those that could not be had. It never rejects because of one file.
 */
export async function readPageFiles(
  source: Pick<IPageFileSource, 'readBytes'>,
  keys: readonly string[],
  isGenuine: (file: IPlannedFile) => boolean,
): Promise<IReadPageFiles> {
  const files: IPlannedFile[] = [];
  const unreadKeys: string[] = [];
  for (let start = 0; start < keys.length; start += batchSize) {
    const batch = keys.slice(start, start + batchSize);
    const batchFiles = await Promise.all(batch.map((key) => readPageFile(source, key)));
    batchFiles.forEach((file, index) => {
      if (file !== null && isGenuine(file)) files.push(file);
      else unreadKeys.push(...batch.slice(index, index + 1));
    });
  }
  return { files, unreadKeys };
}

/** Reads one file with its hash; `null` when it cannot be read. */
async function readPageFile(
  source: Pick<IPageFileSource, 'readBytes'>,
  key: string,
): Promise<IPlannedFile | null> {
  const body = await source.readBytes(key).catch(() => null);
  return body === null
    ? null
    : { key, body, stage: PublishStage.pages, sha256: await hashBytes(body) };
}
