import type { ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import type { IWriterKitModule } from '@stainlex/writer-kit';

import type { ISharedParts } from './i-shared-parts.js';

/**
 * What every build pipeline shares, whichever writers it builds (ruling ON-22): the core's shared parts, the output
 * writer and the snippet sources.
 * Unconfirmed name.
 */
export interface IPipelineParts extends ISharedParts {
  /** Writes and commits the output files. */
  writerKitModule: IWriterKitModule;
  /** Every target's snippet source, in registry order, for SDKJSON (M8 task 720). */
  snippetSources: readonly ISdkJsonSnippetSource[];
}
