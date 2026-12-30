import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { open, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type {
  IBackupStore,
  IListedFile,
  IPublishedFile,
  IPublishOptions,
  IPublishTarget,
} from '@stainlex/status';

import { accessWhenFree, hasErrorCode } from './file-access.function.js';
import { FolderChangeService } from './folder-change.service.js';
import { toPublishKey, toPublishPath } from './publish-key-path.function.js';

/** How many files a listing reads at once, so that a page with a long history does not run out of open files. */
const listBatchSize = 32;

/** @returns the tag of a version: the hash of its bytes, so a file somebody else changed has another one. */
function toEntityTag(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Publishes the page to a folder: for a preview, and for a web server of one's own (F50, design part 1 §5.1).
 *
 * @remarks
 * **Guaranteed, on Windows, Linux and macOS, on a disk of the machine:**
 * - A reader gets a file whole, the old one or the new one, also after a crash or a power cut.
 * - The conditions of a write hold between all writers that use this class: in one process, in several, and in containers
 *   that share the folder. A writer that dies holds the others up for a few seconds and leaves nothing half done.
 * - No key leads outside the folder; one that could is refused with `PublishKeyInvalidException`.
 *
 * **Not guaranteed:**
 * - Anything on a network drive or a synchronised folder (SMB, NFS, OneDrive), where a rename may not be one step, or may
 *   be seen late. Two machines that publish need an object store.
 * - A condition against other programs: one that changes a file between the check and the rename is overwritten.
 * - A delete that stands still for seconds halfway; see `FolderChangeService.remove`.
 * - That a file is in its place after a power cut right after the write. The next pass writes what is missing.
 *
 * A folder keeps no headers, so the web server has to set the media type and `Cache-Control`. Every writer must run as
 * the same user, or as users who may change each other's files. Where the disk ignores case, as on Windows, keys that
 * differ only in case are one file. The folder `.stainlex-publish` inside is the writers' own.
 */
export class FolderPublishTarget implements IPublishTarget, IBackupStore {
  private readonly folder: string;

  private readonly changes: FolderChangeService;

  /** @param folder - the folder's path; the first write creates it. */
  constructor(folder: string) {
    this.folder = resolve(folder);
    this.changes = new FolderChangeService(this.folder);
  }

  /** @inheritdoc */
  async read(key: string): Promise<IPublishedFile | null> {
    const bytes = await this.readWhole(this.resolvePath(key));
    return bytes === null ? null : { text: bytes.toString('utf8'), entityTag: toEntityTag(bytes) };
  }

  /** @inheritdoc */
  async readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const bytes = await this.readWhole(this.resolvePath(key));
    return bytes === null ? null : Uint8Array.from(bytes);
  }

  /** @inheritdoc */
  async write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    const path = this.resolvePath(key);
    const isWritten = await this.changes.replace(path, body, () =>
      this.isWriteAllowed(path, options),
    );
    return isWritten ? toEntityTag(body) : null;
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * Only this user can read the file: what is written in pieces is no page.
   */
  async writePieces(key: string, pieces: AsyncIterable<Uint8Array>): Promise<void> {
    await this.changes.replace(this.resolvePath(key), pieces, () => Promise.resolve(true), 0o600);
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * Every file is read, because its tag is the hash of its bytes. Files that no key can name, such as `.htaccess`, and
   * links are left out.
   */
  async list(prefix: string): Promise<IListedFile[]> {
    const keys = (await this.collectKeys('', prefix)).sort();
    const files: IListedFile[] = [];
    for (let start = 0; start < keys.length; start += listBatchSize) {
      const batch = keys.slice(start, start + listBatchSize);
      const listed = await Promise.all(batch.map((key) => this.describeFile(key)));
      files.push(...listed.filter((file) => file !== null));
    }
    return files;
  }

  /** @inheritdoc */
  async delete(key: string): Promise<void> {
    const path = this.resolvePath(key);
    if ((await this.readWhole(path)) !== null) {
      await this.changes.remove(path);
    }
  }

  /** @returns the absolute path of a key's file. */
  private resolvePath(key: string): string {
    return join(this.folder, toPublishPath(key));
  }

  /** Whether the condition of a write holds for the file as it is now. */
  private async isWriteAllowed(path: string, options: IPublishOptions): Promise<boolean> {
    if (options.ifMatch === undefined && options.ifNoneMatch === undefined) {
      return true;
    }
    const bytes = await this.readWhole(path);
    return options.ifMatch === undefined
      ? bytes === null
      : bytes !== null && toEntityTag(bytes) === options.ifMatch;
  }

  /** @returns the file's bytes; `null` when there is no file. */
  private async readWhole(path: string): Promise<Buffer | null> {
    try {
      return await accessWhenFree(() => readFile(path));
    } catch (error) {
      if (hasErrorCode(error, ['ENOENT'])) {
        return null;
      }
      throw error;
    }
  }

  /** @returns the file as a listing names it; `null` when it was deleted since its folder was read. */
  private async describeFile(key: string): Promise<IListedFile | null> {
    try {
      // One open file, so the tag and the time are of the same version.
      const file = await accessWhenFree(() => open(this.resolvePath(key), 'r'));
      try {
        const { mtime } = await file.stat();
        // Piece by piece, since a backup is as large as the database.
        const hash = createHash('sha256');
        let sizeBytes = 0;
        for await (const piece of file.createReadStream({ autoClose: false })) {
          hash.update(piece as Buffer);
          sizeBytes += (piece as Buffer).byteLength;
        }
        return { key, entityTag: hash.digest('hex'), modifiedAt: mtime, sizeBytes };
      } finally {
        await file.close();
      }
    } catch (error) {
      if (hasErrorCode(error, ['ENOENT'])) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Collects the keys in a folder and below, going only into folders that can hold a key with the prefix.
   *
   * @param path - a folder inside the published one, with a `/` at its end; empty for the published folder itself.
   * @param prefix - what each key begins with.
   * @returns the keys; none when the folder is not there.
   */
  private async collectKeys(path: string, prefix: string): Promise<string[]> {
    const keys: string[] = [];
    for (const entry of await this.readFolder(path)) {
      const entryPath = `${path}${entry.name}`;
      const key = entry.isFile() ? toPublishKey(entryPath) : null;
      if (key?.startsWith(prefix) === true) {
        keys.push(key);
      }
      if (entry.isDirectory() && this.canHoldKeys(entryPath, prefix)) {
        keys.push(...(await this.collectKeys(`${entryPath}/`, prefix)));
      }
    }
    return keys;
  }

  /** Whether a folder can hold a key with the prefix: the folder `history` holds the page `history` too. */
  private canHoldKeys(path: string, prefix: string): boolean {
    return !path.includes('.') && (path.startsWith(prefix) || prefix.startsWith(`${path}/`));
  }

  /** @returns what is in a folder inside the published one; nothing when it is not there. */
  private async readFolder(path: string): Promise<Dirent[]> {
    try {
      return await accessWhenFree(() => readdir(join(this.folder, path), { withFileTypes: true }));
    } catch (error) {
      if (hasErrorCode(error, ['ENOENT'])) {
        return [];
      }
      throw error;
    }
  }
}
