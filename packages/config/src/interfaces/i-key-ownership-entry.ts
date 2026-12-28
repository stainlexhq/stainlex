import type { KeyOrigin } from '../enums/key-origin.enum.js';

/**
 * One documented key pattern and the feature that owns it.
 */
export interface IKeyOwnershipEntry {
  /** The key pattern: `*` is one name in a user-defined map, `[]` each sequence item. */
  keyPattern: string;
  /** The owning feature's id, for example `F13`. */
  feature: string;
  /** The phase the owning feature ships in. */
  phase: number;
  /** Whether Stainless defines the key or only stainlex does. */
  origin: KeyOrigin;
}
