import type { DiagnosticSeverity } from '@stainlex/diagnostics';

import type { ISpeakeasyFileSource } from './i-speakeasy-file-source.js';

/**
 * One `Import/*` finding about a Speakeasy file, before it is placed on a key.
 */
export interface ISpeakeasyFinding {
  /** The `Import/*` code. */
  code: string;
  /** The severity the catalogue allows for the code. */
  severity: DiagnosticSeverity;
  /** The file the finding is about, or `null` when it concerns the project as a whole. */
  file: ISpeakeasyFileSource | null;
  /** The key the finding points at, one segment per mapping key or sequence index. */
  segments: readonly string[];
  /** One sentence naming the key and what happens to it. */
  message: string;
  /** What the user does about it. */
  fix: string;
  /** The vendor doc or map row it was mapped from, for `detail`. */
  reason: string;
}
