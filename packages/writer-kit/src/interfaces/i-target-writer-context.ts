import type { ISdkJson } from './i-sdk-json.js';

/**
 * What a target writer needs besides the SDK model.
 *
 * @remarks
 * Kept to values that cannot be derived from the model, and carried as a context object so a later
 * addition does not change the `ITargetWriter.write` signature of every target.
 */
export interface ITargetWriterContext {
  /** The stainlex version that is generating the SDK, stamped into the generated files' headers. */
  generatorVersion: string;
  /**
   * The build's SDKJSON, for a writer whose `isSdkJsonNeeded(model)` is true (the TypeScript writer
   * with `mcp_server`, M20's docs target); `null` for every other writer (M8 task 720, D172).
   */
  sdkJson: ISdkJson | null;
}
