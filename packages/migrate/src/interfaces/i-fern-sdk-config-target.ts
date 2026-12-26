import type { IJsonObject } from '@stainlex/config';

import type { IFernSdkConfigOutput } from './i-fern-sdk-config-output.js';

/**
 * One `targets[]` entry of `sdk-config.yml`
 * (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24).
 */
export interface IFernSdkConfigTarget {
  /** `language`: `typescript`, `python`, `java`, `kotlin`, `go`, `csharp`, `php`, `ruby`, `rust`, `swift`, `cli`, `mcp` or `terraform`. */
  language: string;
  /** `package.packageName`, the registry package name. */
  packageName: string | null;
  /** `package`, whole: its other keys are metadata, such as `license`. */
  package: IJsonObject;
  /** `generatorVersion`, the pin of Fern's generator, or `null`. */
  generatorVersion: string | null;
  /**
   * `generation`: the target's generation settings; a CLI target's `binaryName` is here
   * (https://buildwithfern.com/learn/cli-generator/get-started/quickstart, retrieved 2026-12-25).
   */
  generation: IJsonObject;
  /** The target's `output`, which replaces the top-level one entirely, or `null` to inherit it. */
  output: IFernSdkConfigOutput | null;
  /** The 1-based line of the entry, so a finding points at it. */
  line: number;
}
