import type {
  IBuildOutcome,
  IConformanceReport,
  IDiffOutcome,
  IDoctorReport,
  IMigrateOutcome,
  IPreviewOutcome,
  IReleaseStatusOutcome,
} from '@stainlex/core';
import { DomainException } from '@stainlex/diagnostics';
import type { IDenoSetupOutcome, IMonitorRunReport, IMonitorWriteOutcome } from '@stainlex/monitor';
import type { IPostmanGenerateOutcome } from '@stainlex/postman';
import { type IStorePublishOutcome, PublishResult } from '@stainlex/status';
import { CommanderError } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';

/**
 * Decides the CLI's exit code (F42, conventions §4).
 */
export class ExitCodeService {
  /**
   * The exit code of a run that finished.
   *
   * @param outcome - the run's outcome.
   * @returns the exit code of the outcome's `error` when there is one; else `1` when the run failed
   *   (a diagnostic at or above `--fail-on`, a Fatal, or a failed step), else `0`.
   */
  resolveOutcomeExitCode(outcome: Pick<IBuildOutcome, 'error' | 'isFailing'>): ExitCode {
    if (outcome.error !== null) {
      return this.resolveErrorExitCode(outcome.error);
    }
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of `stainlex status publish` and `stainlex status preview` (F50).
   *
   * @param outcome - how the publishing pass ended.
   * @returns `1` when somebody else published during every try, so that this page is not public, else `0`. Whatever keeps the
   *   pass from its end throws instead, and exits through {@link resolveErrorExitCode}.
   */
  resolveStatusPublishExitCode({ result }: Pick<IStorePublishOutcome, 'result'>): ExitCode {
    return result === PublishResult.overtaken ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of `stainlex status doctor` (F50).
   *
   * @param report - what was found.
   * @returns `1` when there is an Error among the findings, else `0`: a Warning or a Note does not fail the command.
   */
  resolveStatusDoctorExitCode({ isFailing }: Pick<IDoctorReport, 'isFailing'>): ExitCode {
    return isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex conformance` run that finished (MB-14).
   *
   * @param report - the run's report.
   * @returns `1` when a scenario failed or, on an unfiltered run, a contract row is uncovered (the
   *   report's `isFailing`), else `0`. A target with no driver, an invalid scenario or a pattern
   *   matching nothing throws instead, and exits `2` through {@link resolveErrorExitCode}.
   */
  resolveConformanceExitCode(report: IConformanceReport): ExitCode {
    return report.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex diff` run that finished (F41).
   *
   * @param outcome - the run's outcome.
   * @returns `1` when a kept diagnostic is at or above `--fail-on` (the outcome's `isFailing`), else
   *   `0`. An unacknowledged break is an Error, so it exits `1`; an acknowledged one does not. A
   *   side that does not build, an unknown revision or a missing toolchain throws instead, and exits
   *   through {@link resolveErrorExitCode}.
   */
  resolveDiffExitCode(outcome: IDiffOutcome): ExitCode {
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex migrate` run that finished (F46).
   *
   * @param outcome - the run's outcome.
   * @returns `1` on any unsuppressed Error or Fatal, or when no config or spec could be read (the
   *   outcome's `isFailing`), else `0`: a Warning or a Note does not fail the command. A missing
   *   spec throws instead, or is the outcome's `error` once `--write` has changed files; both exit
   *   through {@link resolveErrorExitCode}.
   */
  resolveMigrateExitCode(outcome: IMigrateOutcome): ExitCode {
    return this.resolveOutcomeExitCode(outcome);
  }

  /**
   * The exit code of a `stainlex preview` run that finished (F40).
   *
   * @param outcome - the run's outcome.
   * @returns `1` when the diff failed or a finding the change introduced is at or above `--fail-on`
   *   (the outcome's `isFailing`), else `0`. A missing spec, an unknown base or a build that does
   *   not produce an SDK throws instead, and exits through {@link resolveErrorExitCode}.
   */
  resolvePreviewExitCode(outcome: IPreviewOutcome): ExitCode {
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex release status` run that finished (F38).
   *
   * @param outcome - the run's outcome.
   * @returns `1` when a finding is at or above `--fail-on` (the outcome's `isFailing`), else `0`.
   *   A missing release file, a missing tag or an `origin` with no address throws instead, and exits
   *   through {@link resolveErrorExitCode}.
   */
  resolveReleaseStatusExitCode(outcome: IReleaseStatusOutcome): ExitCode {
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex monitor run` that finished (F48, design §3.4).
   *
   * @param report - the run's report.
   * @returns `1` when a check failed, a message was not delivered or a `Monitor/*` Error was raised (the report's
   *   `isFailing`), else `0`. A bad flag or a missing check directory throws instead, and exits through
   *   {@link resolveErrorExitCode}.
   */
  resolveMonitorRunExitCode(report: IMonitorRunReport): ExitCode {
    return report.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex monitor init`, `import runscope` or `generate` that finished (F48, design §3.4).
   *
   * @param outcome - what the command wrote or refused to write.
   * @returns `1` when a `Monitor/*` Error was raised (the outcome's `isFailing`), else `0`.
   */
  resolveMonitorWriteExitCode(outcome: IMonitorWriteOutcome): ExitCode {
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex postman generate` that finished (F49).
   *
   * @param outcome - what `generate` wrote or listed.
   * @returns `1` when the run stopped before the SDK model (the outcome's `isFailing`), as `lint` does, else `0`.
   *   `Postman/ConverterMissing` (2) and `Postman/ConversionFailed` (1) throw instead, and exit through
   *   {@link resolveErrorExitCode}.
   */
  resolvePostmanGenerateExitCode(outcome: IPostmanGenerateOutcome): ExitCode {
    return outcome.isFailing ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a `stainlex monitor setup` that finished (R2).
   *
   * @param outcome - what the setup did.
   * @returns `1` when it refused with a `Monitor/Deno*` diagnostic, else `0`, whether it set up or found itself
   *   already set up. A fault in stainlex itself throws instead, and exits through {@link resolveErrorExitCode}.
   */
  resolveMonitorSetupExitCode(outcome: IDenoSetupOutcome): ExitCode {
    return outcome.diagnostics.length > 0 ? ExitCode.failed : ExitCode.success;
  }

  /**
   * The exit code of a run that threw.
   *
   * @param error - what was thrown.
   * @returns `0` for commander's own help and version exits; `2` for any other commander error, all
   *   of which are usage errors; a `DomainException`'s own `exitCode`; and `3` for everything else.
   * @remarks
   * Commander reports a bad flag value or an unknown command with its own exit code `1`, which
   * would read as a failed build, so it is remapped to `2` (F42). Anything that is not a deliberate,
   * typed failure is an internal fault in stainlex, never a finding about the user's input: an
   * unknown diagnostic code, a duplicate writer or a plain `Error` all exit `3`.
   */
  resolveErrorExitCode(error: unknown): ExitCode {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? ExitCode.success : ExitCode.usage;
    }
    if (error instanceof DomainException) {
      return error.exitCode === 1 ? ExitCode.failed : ExitCode.usage;
    }
    return ExitCode.internal;
  }
}
