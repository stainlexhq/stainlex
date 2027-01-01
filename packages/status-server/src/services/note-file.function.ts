import type { IBackupStore } from '@stainlex/status';

/**
 * Writes a note to the private store (F50, design part 3 §16.2): a small file whose key says everything.
 *
 * @param files - the private store.
 * @param key - the note's key.
 * @param text - what is in it, for whoever clears the store up.
 * @returns once it is there; rejects when the store does not take it.
 */
export function writeNoteFile(files: IBackupStore, key: string, text: string): Promise<void> {
  const pieces = {
    async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
      yield await Promise.resolve(new TextEncoder().encode(text));
    },
  };
  return files.writePieces(key, pieces, 'text/plain; charset=utf-8');
}
