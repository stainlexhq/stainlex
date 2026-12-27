import type { IConfigKeyClassification } from '@stainlex/core';
import type { SchemaObject } from 'ajv';

/**
 * What `stainlex explain <key>` says about one config key: how stainlex reads it, and what the config schema says of it
 * (M11 design v2 §5.2).
 */
export interface IConfigKeyExplanation extends IConfigKeyClassification {
  /** The config schema's description of the key, or `null` when it gives none. */
  readonly description: string | null;
  /** The part of the config schema that describes the key, compilable on its own, or `null` when there is none. */
  readonly schema: SchemaObject | null;
}
