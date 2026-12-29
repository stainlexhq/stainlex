import type { IPublishTarget } from './publish-target.port.js';

/** The private store of the backups (F50, design part 3 §16.2): `backupTo` of `status.yml`. */
export interface IBackupStore extends Pick<IPublishTarget, 'list' | 'delete'> {
  /**
   * Writes a file that is too large to hold in memory. It is there whole, or not at all.
   *
   * @param key - the file's key.
   * @param pieces - its bytes. The store may ask for them again from the start.
   * @param contentType - its media type.
   * @returns once the file is there; rejects when it cannot be written.
   */
  writePieces(key: string, pieces: AsyncIterable<Uint8Array>, contentType: string): Promise<void>;
}
