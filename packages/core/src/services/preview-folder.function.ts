import { readdir } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { type IPublishManifest, resolvePublishHeaders } from '@stainlex/status';
import { FolderPublishTarget, parseStoreAddress } from '@stainlex/status-runners';
import type { IApiPreviewFile } from '@stainlex/status-server';

import { PreviewFolderRefusedException } from '../exceptions/preview-folder-refused.exception.js';
import type {
  IPreviewFolder,
  IStatusAdminPreviewRequest,
} from '../interfaces/i-status-preview-request.js';

/**
 * Refuses a folder in which a preview would change what readers get, or write among somebody's own files.
 *
 * @param request - the folder, and the page's own store as far as it is known.
 * @throws {PreviewFolderRefusedException} when the folder may not be written to.
 */
export async function assertPreviewFolder({
  configDirectory,
  folder,
  publishTo,
}: IPreviewFolder): Promise<void> {
  if (publishTo !== undefined && parseStoreAddress(publishTo) === null) {
    const pageFolder = resolve(configDirectory, publishTo);
    if (isInside(folder, pageFolder) || isInside(pageFolder, folder)) {
      throw new PreviewFolderRefusedException(folder, 'Readers get the page from there.');
    }
  }
  const names = await readdir(folder).catch((error: NodeJS.ErrnoException): string[] => {
    if (error.code === 'ENOENT') return [];
    throw new PreviewFolderRefusedException(folder, 'It is not a folder that can be read.');
  });
  // An earlier preview has a publish.json, and is brought up to date.
  if (names.length > 0 && !names.includes('publish.json')) {
    throw new PreviewFolderRefusedException(folder, 'There are other files in it.');
  }
}

/**
 * Writes the page that the admin drew to a folder. What an earlier preview had and this one has not is deleted.
 *
 * @param request - the folder and the files.
 * @throws {PreviewFolderRefusedException} when the folder may not be written to.
 * @throws {PublishKeyInvalidException} for a key that would lead out of the folder.
 */
export async function writePreviewFolder(request: IStatusAdminPreviewRequest): Promise<void> {
  await assertPreviewFolder(request);
  const { files, folder } = request;
  const target = new FolderPublishTarget(folder);
  const earlier = await target.read('publish.json');
  for (const file of files) {
    await target.write(file.key, toBytes(file), resolvePublishHeaders(file.key));
  }
  const keys = new Set(files.map(({ key }) => key));
  const earlierKeys = Object.keys(parseFiles(earlier?.text));
  for (const key of earlierKeys.filter((candidate) => !keys.has(candidate))) {
    await target.delete(key);
  }
}

/** @returns the files an earlier `publish.json` lists; none when it cannot be read. */
function parseFiles(text = '{}'): IPublishManifest['files'] {
  try {
    return (JSON.parse(text) as Partial<IPublishManifest>).files ?? {};
  } catch {
    return {};
  }
}

/** @returns what is in a file. */
function toBytes({ content, encoding }: IApiPreviewFile): Uint8Array {
  return Buffer.from(content, encoding === 'base64' ? 'base64' : 'utf8');
}

/** Whether a folder is another one, or somewhere in it. */
function isInside(folder: string, outerFolder: string): boolean {
  const path = relative(outerFolder, folder);
  return path.split(sep)[0] !== '..' && !isAbsolute(path);
}
