import { emergencyLimits } from '../constants/emergency-limits.constant.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';

/** The id of an incident or a component. */
const id = '[a-z0-9]{12}';

/** The changes made without the admin. */
const emergencyKeyPattern = new RegExp(`^emergency/(${id})\\.json$`);

/** The files of one incident or component: they are deleted with it, at once. */
const recordKeyPattern = new RegExp(
  `^(?:incidents/(${id})|api/v2/(?:incidents|components)/(${id})\\.json)$`,
);

/** The pages of incidents and months, and the files of incidents: their addresses outlive the public model. */
const oldKeyPattern = new RegExp(
  `^(?:incidents/${id}|api/v2/incidents/${id}\\.json|history/\\d{4}-\\d{2})$`,
);

/** Files named by their hash, which copies of the page still load after it has changed. */
const hashedKeyPattern = /^(?:assets|site)\//;

/** The keys only stainlex writes. An owner may keep files of their own beside them, such as `robots.txt`. */
const ownKeyPattern =
  /^(?:assets\/[\da-f]{32}\.[a-z\d]+|site\/[\da-f]{64}\.json|history\/\d{4}-\d{2}|api\/v2\/[a-z\d/-]+\.json)$/;

/**
 * @param key - a file's key.
 * @returns the id of the incident or component whose own file it is; `null` for any other file.
 */
export function readRecordId(key: string): string | null {
  const match = recordKeyPattern.exec(key);
  return match?.[1] ?? match?.[2] ?? null;
}

/**
 * @param key - a published file's key.
 * @returns whether the file stays when its incident or month leaves the public model.
 */
export function isOldFileKey(key: string): boolean {
  return oldKeyPattern.test(key);
}

/**
 * @param key - a published file's key.
 * @returns whether the file is named by its hash, so that older copies of the page need it for a while.
 */
export function isHashedKey(key: string): boolean {
  return hashedKeyPattern.test(key);
}

/**
 * @param id - the id of a change made without the admin.
 * @returns the key of its file.
 */
export function toEmergencyKey(id: string): string {
  return `emergency/${id}.json`;
}

/**
 * @param key - the key of any file in the store.
 * @returns the id of the change made without the admin whose file it is; `null` for a file with any other name.
 */
export function readEmergencyId(key: string): string | null {
  return emergencyKeyPattern.exec(key)?.[1] ?? null;
}

/**
 * @param file - a file of `emergency/`, as the store lists it.
 * @returns whether it may be the record of a change: its name is one of ours, and it is not too large to be read.
 */
export function isRecordedChange({ key, sizeBytes }: IListedFile): boolean {
  return readEmergencyId(key) !== null && sizeBytes <= emergencyLimits.maximumBytes;
}

/**
 * @param key - the key of any file in the store.
 * @returns whether nobody but stainlex can have written it. Never for a file in `emergency/`.
 */
export function isOwnKey(key: string): boolean {
  return recordKeyPattern.test(key) || ownKeyPattern.test(key);
}
