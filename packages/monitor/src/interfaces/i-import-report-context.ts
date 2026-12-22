import type { IKeptValue } from './i-kept-value.js';
import type { IMovedSecret } from './i-moved-secret.js';
import type { IRunscopeSubtestTarget } from './i-runscope-subtest-target.js';
import type { IWrittenMarker } from './i-written-marker.js';

/**
 * What the Runscope import report names besides the import items (F48, appendix C.4, appendix 2 J.4): where the
 * import came from, who ran it, and the secrets moved and the plain values kept. It never holds a value.
 */
export interface IImportReportContext {
  /** The file names or the bucket key the import read, as the report's "from" line prints them. */
  source: string;
  /** The stainlex version that ran the import. */
  version: string;
  /** Every secret moved to an environment variable, across the checks and environments of the import. */
  movedSecrets: readonly IMovedSecret[];
  /** The plain values left as written, listed for review. */
  keptValues: readonly IKeptValue[];
  /** The subtest targets not in the import, each written as a stub check, listed to import (F48, 2026-12-12). */
  subtestStubs: readonly IRunscopeSubtestTarget[];
  /**
   * The `channels:` block of the alert channels the import found, as YAML, when `config.yml` already exists and the
   * user must add it (M17 task 1244); `null` when `config.yml` was planned or there is no channel. It holds only
   * `{{env.NAME}}` references and recipient addresses.
   */
  channelBlock: string | null;
  /** Each `unconverted` marker written, in file order then line order (M17 design 2 §8.6). */
  markers: readonly IWrittenMarker[];
}
