import type { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';

/** Which code samples are written, and where (F36), with every default filled in. */
export interface ICodeSampleSettings {
  /** The spec fields to write, each once, in the order the config names their providers. */
  providers: readonly CodeSampleProvider[];
  /** The languages to write, in SDKJSON's order: the SDK languages, then curl and PowerShell. */
  languages: readonly string[];
  /**
   * The endpoints that get no raw-HTTP sample, such as `post /pets`, because every method that calls
   * them is left out of `http` by its `skip` or `only`.
   */
  endpointsWithoutHttp: ReadonlySet<string>;
  /** The methods whose `skip` or `only` leaves this target out, by `ISampledMethod.methodPath`. */
  skippedMethodPaths: ReadonlySet<string>;
}
