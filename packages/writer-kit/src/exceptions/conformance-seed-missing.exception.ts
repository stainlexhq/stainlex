import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `conformance --offline` runs outside a stainlex source checkout and what the target's
 * driver needs is not in the cache: Python's conformance venv, or Go's modules (M18 task 1355; the
 * 0.1.4 hotfix's refusal, task 1302, kept for a cold `--offline` cache).
 *
 * @remarks
 * Exit `2`, invalid usage: nothing was run, and a run without `--offline`, which installs online on
 * first use, is the fix. It lives in writer-kit, beside `TargetConfigurationException`, where the
 * drivers' port declares the cache probe whose failure it reports.
 */
export class ConformanceSeedMissingException extends DomainException {
  readonly code = 'conformanceSeedMissing';

  readonly exitCode = 2;

  /**
   * @param target - the target whose conformance ran, for example `python`.
   */
  constructor(readonly target: string) {
    super(
      `${target} conformance needs its environment in the cache, and --offline installs nothing; run it once without --offline. See docs/cli/commands/conformance.md.`,
    );
  }
}
