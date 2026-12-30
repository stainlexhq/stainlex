import { DiagnosticSeverity, DomainException } from '@stainlex/diagnostics';

import { doctorLimits } from '../constants/doctor-limits.constant.js';
import { DoctorCheckTimedOutException } from '../exceptions/doctor-check-timed-out.exception.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorReport, IDoctorResult } from '../interfaces/i-doctor-report.js';
import { describeFailure } from './describe-failure.function.js';
import { withinTime } from './within-time.function.js';

/**
 * Makes every check of a status page, and says of each what is wrong and what to do (F50, design part 3 §16.1).
 *
 * @remarks
 * The checks run side by side. One that fails or hangs is a finding of its own and holds up none of the others, so this
 * never rejects.
 */
export class DoctorService {
  /** @param parts - the checks, in the order they are shown. */
  constructor(private readonly parts: readonly IDoctorPart[]) {}

  /** @returns what every check found. */
  async run(): Promise<IDoctorReport> {
    const checks = await Promise.all(
      this.parts.flatMap((part) => part.listChecks()).map((check) => this.runCheck(check)),
    );
    const isFailing = checks.some(({ findings }) =>
      findings.some(({ severity }) => severity === DiagnosticSeverity.error),
    );
    return { checks, isFailing };
  }

  private async runCheck({ name, failure, run }: IDoctorCheck): Promise<IDoctorResult> {
    const { checkTimeoutMs } = doctorLimits;
    try {
      const findings = await withinTime(
        run(),
        checkTimeoutMs,
        () => new DoctorCheckTimedOutException(checkTimeoutMs),
      );
      return { name, findings };
    } catch (error) {
      // What stopped the check, such as a Node that is too old, can have a code that says more than the check's own.
      const isKnown = error instanceof DomainException && error.code.startsWith('Status/');
      const code = isKnown ? error.code : failure.code;
      return { name, findings: [{ ...failure, code, problem: describeFailure(error) }] };
    }
  }
}
