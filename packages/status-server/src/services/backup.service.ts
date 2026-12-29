import type { IClock } from '@stainlex/writer-kit';

import { BackupFailedException } from '../exceptions/backup-failed.exception.js';
import type { IBackup } from '../interfaces/i-backup.js';
import type { IBackupOptions } from '../interfaces/i-backup-options.js';
import type { IMadeBackup } from '../interfaces/i-made-backup.js';
import type { BackupKeepService } from './backup-keep.service.js';
import { toBackup, toBackupKey, toBackupPrefix } from './backup-name.function.js';

/**
 * Copies the database to the private store, and clears away what the copy supersedes (F50, design part 3 §16.2).
 *
 * @remarks
 * **What counts as a backup is what the store lists, whole.** The copy was opened and checked before it is sent, and the store
 * must then list it with every byte. Only after that is an older one deleted, so a process that dies at any point leaves at
 * least the backups there were. Nothing about a backup is kept in the database, which may be gone when one is needed.
 *
 * A backup holds email addresses and hashes of secrets. It goes to the private store alone, and no message has more of it than
 * its name and size.
 */
export class BackupService {
  /**
   * @param options - what copies the database, and the private store.
   * @param keeps - says which backups stay.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly options: IBackupOptions,
    private readonly keeps: BackupKeepService,
    private readonly clock: IClock,
  ) {}

  /**
   * @param pageId - the page.
   * @returns its backups in the store, the newest first; rejects when the store cannot be read.
   */
  async listBackups(pageId: string): Promise<IBackup[]> {
    const files = await this.options.files.list(toBackupPrefix(pageId));
    return files
      .map((file) => toBackup(pageId, file))
      .filter((backup) => backup !== null)
      .sort((left, right) => right.atMs - left.atMs);
  }

  /**
   * Makes one backup.
   *
   * @param pageId - the page.
   * @returns the backup and what became of the older ones.
   * @throws {BackupFailedException} when the store did not keep the whole copy; the refusals of the database and of the store pass through as they are.
   */
  async backUp(pageId: string): Promise<IMadeBackup> {
    // The time comes first: a change during the copy may be missing in it, and then calls for the next one.
    const key = toBackupKey(pageId, this.clock.now().getTime());
    const sizeBytes = await this.sendCopy(key);
    const backups = await this.listBackups(pageId);
    const backup = backups.find((one) => one.key === key);
    if (backup?.sizeBytes !== sizeBytes) {
      throw new BackupFailedException(
        'The store took the copy, and does not list the whole of it.',
      );
    }
    const superseded = this.keeps.listSuperseded(backups).filter((one) => one !== backup);
    const deletedCount = await this.deleteAll(superseded);
    return {
      ...{ backup, deletedCount },
      keptCount: backups.length - deletedCount,
      undeletedCount: superseded.length - deletedCount,
    };
  }

  /** Copies the database and sends the copy, of which only one piece is in memory at a time. @returns its size. */
  private async sendCopy(key: string): Promise<number> {
    let sizeBytes = 0;
    await this.options.useCopy((pieces) =>
      this.options.files.writePieces(
        key,
        countBytes(pieces, (count) => (sizeBytes = count)),
        'application/vnd.sqlite3',
      ),
    );
    return sizeBytes;
  }

  /**
   * Deletes backups one after the other. A store whose key may not delete, which protects the backups from whoever has the
   * server, keeps them all.
   *
   * @returns how many are gone.
   */
  private async deleteAll(backups: readonly IBackup[]): Promise<number> {
    let deletedCount = 0;
    for (const { key } of backups) {
      const isDeleted = await this.options.files.delete(key).then(
        () => true,
        () => false,
      );
      // What it refuses once it refuses again.
      if (!isDeleted) break;
      deletedCount += 1;
    }
    return deletedCount;
  }
}

/**
 * Counts what goes through, anew each time the pieces are asked for from the start.
 *
 * @param pieces - the bytes.
 * @param note - told how many there were so far.
 * @returns the same pieces.
 */
function countBytes(
  pieces: AsyncIterable<Uint8Array>,
  note: (count: number) => void,
): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
      let count = 0;
      note(count);
      for await (const piece of pieces) {
        count += piece.byteLength;
        note(count);
        yield piece;
      }
    },
  };
}
