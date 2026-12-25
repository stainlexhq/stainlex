import type { DomainException } from '@stainlex/diagnostics';

import type { IInspectedSources } from './i-inspected-sources.js';

/**
 * The config and spec `migrate` reports on, read once its import has been planned or applied (M19
 * design §3.2).
 */
export interface IMigrateSources extends IInspectedSources {
  /** The deliberate failure that stopped the read after files were changed, or `null`. */
  error: DomainException | null;
  /** Whether the run previews an import where no config exists yet, so there is nothing to load. */
  isPreviewWithoutConfig: boolean;
}
