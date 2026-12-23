import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  pinnedConverterDirectory,
  pinnedConverterLockFileName,
  postmanConverterMarkerName,
} from '../constants/postman-converter-setup.constant.js';

/**
 * Computes the setup key: the SHA-256 of the pinned lock's bytes, which `stainlex postman setup` writes into the
 * marker and every loader compares against it.
 *
 * It is the one place the key is computed: setup, the adapter, the seed tool, CI's cache key and the specs call it.
 *
 * @param pinnedDirectory - the directory holding the pinned `package-lock.json`; the pinned one unless a spec passes its own.
 * @returns the key, as lowercase hex.
 */
export function computePinnedSetupKey(pinnedDirectory: string = pinnedConverterDirectory): string {
  const lock = readFileSync(join(pinnedDirectory, pinnedConverterLockFileName));
  return createHash('sha256').update(lock).digest('hex');
}

/**
 * Reads the marker setup wrote last into a converter directory.
 *
 * @param converterDirectory - the converter directory.
 * @returns the marker's content, or `null` when it is missing or unreadable.
 */
export function readSetupMarker(converterDirectory: string): Promise<string | null> {
  return readFile(join(converterDirectory, postmanConverterMarkerName), 'utf8').catch(() => null);
}
