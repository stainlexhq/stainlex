import type { ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import type { IConformanceDriver, ITargetWriter } from '@stainlex/writer-kit';

/**
 * The target packages the composition root registers, and what it registers of them.
 */
export interface ITargetModules {
  /** Every target writer, in registry order: TypeScript, then Python. */
  writers: ITargetWriter[];
  /**
   * The shipped writers (ruling ON-22): what `init`, `build`, `lint` and `watch` write. A preview
   * writer is left out of them and built only by its own conformance run.
   */
  shippedWriters: ITargetWriter[];
  /** Every conformance driver, in the same order. */
  drivers: IConformanceDriver[];
  /**
   * Every target's snippet source, in the same order: what SDKJSON is built from when a writer needs
   * it (M8 task 720, D172).
   */
  snippetSources: readonly ISdkJsonSnippetSource[];
}
