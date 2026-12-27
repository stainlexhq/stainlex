import type { IJsonObject } from '@stainlex/config';

import type { ISpeakeasyFileSource } from './i-speakeasy-file-source.js';

/**
 * A read `gen.yaml` (reference: https://www.speakeasy.com/docs/speakeasy-reference/generation/gen-yaml,
 * retrieved 2026-12-24; fields checked against the pinned mistral `gen.yaml`).
 */
export interface ISpeakeasyGenFile {
  /** The file and its positions. */
  file: ISpeakeasyFileSource;
  /** The top-level mapping: `configVersion`, `generation`, `management`, `features` and one block per language. */
  root: IJsonObject;
}
