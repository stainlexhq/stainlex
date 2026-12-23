import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { JsonValue } from '@stainlex/config';

import {
  pinnedConverterDirectory,
  postmanConverterMarkerName,
  seededConverterCachePath,
} from '../constants/postman-converter-setup.constant.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import { computePinnedSetupKey } from './postman-converter-marker.function.js';

/** The pnpm script that seeds the converter, named in the failure on a miss. */
export const postmanSeedCommand = 'pnpm seed:postman';

/** The checkout, from `src/services/`. */
const defaultRepositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * Returns the converter directory `pnpm seed:postman` installed, for specs that load the converter offline.
 *
 * @param repositoryRoot - the stainlex checkout; this one unless a spec passes its own.
 * @param pinnedDirectory - the directory holding the pinned lock the marker must match; the pinned one unless a spec
 *   passes its own.
 * @returns the seeded directory, whose marker holds the SHA-256 of the pinned lock, as `stainlex postman setup` writes it.
 * @throws Error naming `pnpm seed:postman` when the directory is missing or was seeded for another lock.
 */
export function requireSeeded(
  repositoryRoot: string = defaultRepositoryRoot,
  pinnedDirectory: string = pinnedConverterDirectory,
): string {
  const converterDirectory = join(repositoryRoot, seededConverterCachePath);
  const expectedKey = computePinnedSetupKey(pinnedDirectory);
  let seededKey: string | null = null;
  try {
    seededKey = readFileSync(join(converterDirectory, postmanConverterMarkerName), 'utf8');
  } catch {
    seededKey = null;
  }
  if (seededKey !== expectedKey) {
    throw new Error(
      `The Postman converter ${converterDirectory} is not seeded for lock ${expectedKey}. Run \`${postmanSeedCommand}\` once, online, to seed it; nothing else reads the network.`,
    );
  }
  return converterDirectory;
}

/** One conversion's collection as text with every UUID replaced, which is all the converter randomises besides the faker. */
export function withoutIds(collection: IPostmanCollection | JsonValue): string {
  return JSON.stringify(collection).replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu,
    '<ID>',
  );
}
