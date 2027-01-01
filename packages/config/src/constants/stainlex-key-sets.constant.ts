import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';
import { docsStainlexKeySet } from './docs-stainlex-keys.constant.js';
import { goStainlexKeySet } from './go-stainlex-keys.constant.js';
import { mcpStainlexKeys } from './mcp-stainlex-keys.constant.js';

/**
 * Every feature's stainlex-only keys.
 *
 * @remarks
 * A feature milestone registers its keys by exporting one `IStainlexKeySet` from
 * `<feature>-stainlex-keys.constant.ts` and adding it here, one line. `StainlexConfigSchemaService`
 * composes each fragment onto the Stainless schema, and `honoured-keys.constant.ts` adds the honoured
 * patterns. `tools/check-stainlex-key-sets.mjs` holds the set to the feature page's `stainlex_keys`.
 */
export const stainlexKeySets: readonly IStainlexKeySet[] = [
  docsStainlexKeySet,
  goStainlexKeySet,
  mcpStainlexKeys,
];
