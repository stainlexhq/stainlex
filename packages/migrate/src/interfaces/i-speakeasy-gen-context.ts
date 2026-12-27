import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { ISpeakeasyFileSource } from './i-speakeasy-file-source.js';

/**
 * What every key of one `gen.yaml` shares while it is mapped.
 */
export interface ISpeakeasyGenContext {
  /** The target's language. */
  targetKind: string;
  /** The `gen.yaml`, for a finding's location. */
  file: ISpeakeasyFileSource;
  /** The `repoUrl` the lock holds, or `null`. */
  lockRepoUrl: string | null;
  /** Receives the findings. */
  collector: DiagnosticCollector;
}
