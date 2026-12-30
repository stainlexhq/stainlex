import type { ILeaveNote } from '../interfaces/i-leave-note.js';

/** The end of a note's key: the hash, the time and the reason. */
const namePattern = /^([\da-f]{64})-(\d{1,15})-([a-zA-Z]+)$/u;

/**
 * @param pageId - the page.
 * @returns the start of the key of every note about who left it. It is not in the folder of the page's backups, which is listed
 *   for each of them.
 */
export function toLeaveNotePrefix(pageId: string): string {
  return `leaves/${pageId}/`;
}

/**
 * Names the note about somebody who left (F50, design part 3 §16.2). Everything it says is in its key, so that a listing reads
 * all of them.
 *
 * @param pageId - the page.
 * @param note - who left and when.
 * @returns its key in the private store.
 */
export function toLeaveNoteKey(pageId: string, { addressHash, at, reason }: ILeaveNote): string {
  return `${toLeaveNotePrefix(pageId)}${addressHash}-${String(at)}-${reason}`;
}

/**
 * Reads the key of a file in the private store.
 *
 * @param pageId - the page.
 * @param key - the key, as the store lists it.
 * @returns the note; `null` for whatever we did not name.
 */
export function toLeaveNote(pageId: string, key: string): ILeaveNote | null {
  const [, addressHash, at, reason] =
    namePattern.exec(key.slice(toLeaveNotePrefix(pageId).length)) ?? [];
  if (addressHash === undefined || at === undefined || reason === undefined) return null;
  return { addressHash, at: Number(at), reason };
}
