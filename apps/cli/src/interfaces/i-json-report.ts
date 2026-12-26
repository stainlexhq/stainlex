import type { IAppliedPatch, IImportSummary } from '@stainlex/core';
import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IJsonReportError } from './i-json-report-error.js';
import type { IJsonSkippedMember } from './i-json-skipped-member.js';
import type { IJsonWrittenTarget } from './i-json-written-target.js';

/**
 * What `--format json` prints for a run that finished: the result of one `build` or `lint`.
 *
 * @remarks
 * Keys are written in this order on every run. The diagnostics are F4's JSON objects, field order
 * included, so a consumer of F4's diagnostic shape reads them unchanged. Its published schema is
 * `cliResultSchema`, one of the results `stainlex schema --result` prints (`resultSchema`). Every path is relative to the
 * workspace root, POSIX-separated.
 */
export interface IJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /**
   * Whether the run failed: exactly when the run's own exit code is `1`. A signal that interrupts
   * the run after the result is printed exits `130` or `143` and does not change it.
   */
  isFailing: boolean;
  /** Every finding, in the collector's order. */
  diagnostics: readonly IDiagnostic[];
  /** The targets written. */
  writtenTargets: readonly IJsonWrittenTarget[];
  /**
   * The targets not written: each has a shape it cannot write yet (`Unsupported/NotYetWritten`) or
   * a failed lint or test step. The docs site is written before it is checked, so it is here when its
   * check failed, although its files are written.
   */
  failedTargets: readonly string[];
  /**
   * The methods and models `build --skip-unsupported` left out of a written target, target by
   * target, in the order their `Unsupported/Skipped` Warnings come; empty when none (task 1313).
   */
  skipped: readonly IJsonSkippedMember[];
  /**
   * The patches `lint --fix` applied to the config before this run's lint, in the order applied;
   * empty for every other run (task 1365).
   */
  applied: readonly IAppliedPatch[];
  /** The deliberate failure that ended the run, or `null`. */
  error: IJsonReportError | null;
  /** What `init` imported (M19 design appendix §9); `null` for `build` and `lint`, and for an `init` that guessed from the spec. */
  import: IImportSummary | null;
  /** The config the project already had, when `init` found nothing to set up and changed no file; else `null`. */
  existingConfig: string | null;
}
