import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import type { IConditionEvidence } from '../interfaces/i-condition-evidence.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/** The percentile `p95Ms` reports. */
const p95Fraction = 0.95;

/**
 * Builds the run report (F48, design §5 step 9, appendix C.2) and the figures read from it.
 */
export class RunReportService {
  /**
   * @param redaction - removes the run's secrets from every report string.
   */
  constructor(private readonly redaction: SecretRedactionService = new SecretRedactionService()) {}

  /**
   * Builds the report.
   *
   * @remarks
   * The input's strings must already be redacted ({@link redact}). The run fails when a check `failed` or was
   * `skipped`, a diagnostic is an Error, or a notification or a delivery `failed`.
   *
   * @param input - the label, the two instants, the results, the notifications and the diagnostics.
   * @returns the report: instants as ISO 8601 UTC, checks sorted by name, keys in appendix C.2's order.
   */
  buildReport(input: IRunReportInput): IMonitorRunReport {
    const checks = [...input.results].sort((a, b) =>
      a.name < b.name ? -1 : Number(a.name > b.name),
    );
    return {
      schemaVersion: 1,
      ...(input.runId === undefined ? {} : { runId: input.runId }),
      ...(input.location === undefined ? {} : { location: input.location }),
      label: input.label,
      startedAt: input.startedAt.toISOString(),
      finishedAt: input.finishedAt.toISOString(),
      isFailing: this.isFailing(checks, input),
      checks,
      notifications: [...input.notifications],
      ...(input.deliveries === undefined ? {} : { deliveries: [...input.deliveries] }),
      diagnostics: [...input.diagnostics],
    };
  }

  /** Whether a check failed or was skipped, a diagnostic is an Error, or a notification or a delivery failed. */
  private isFailing(checks: readonly IMonitorCheckResult[], input: IRunReportInput): boolean {
    return (
      checks.some(
        ({ status }) =>
          status === MonitorCheckStatus.failed || status === MonitorCheckStatus.skipped,
      ) ||
      input.diagnostics.some(({ severity }) => severity === DiagnosticSeverity.error) ||
      input.notifications.some(({ status }) => status === MonitorNotificationStatus.failed) ||
      (input.deliveries ?? []).some(({ status }) => status === DeliveryStatus.failed)
    );
  }

  /**
   * The 95th percentile of how long the checks that ran took, by nearest rank: the value at rank `ceil(0.95 * n)`
   * of the durations sorted ascending.
   *
   * @param results - the check results; `skipped` and `notRun` ones have no whole run and are left out.
   * @returns the duration in milliseconds, or `null` when no check ran.
   */
  p95Ms(results: readonly IMonitorCheckResult[]): number | null {
    const durations = results
      .filter(
        ({ status }) =>
          status === MonitorCheckStatus.passed || status === MonitorCheckStatus.failed,
      )
      .map(({ durationMs }) => durationMs)
      .sort((a, b) => a - b);
    return durations[Math.ceil(p95Fraction * durations.length) - 1] ?? null;
  }

  /**
   * Removes the run's secrets from every free-text string of a report's input (design §5 step 9).
   *
   * @remarks
   * A check's `name` and `file` are kept as written: they are the keys Slack routing, the state file and the
   * schedules join on, the name is schema-constrained and the path is the author's, so neither carries a secret.
   *
   * @param input - the input as the run produced it.
   * @param set - the run's redaction set.
   * @returns the same input with every label, reason, URL, excerpt, assertion text and diagnostic message
   *   redacted.
   */
  redact(input: IRunReportInput, set: IRedactionSet): IRunReportInput {
    const redact = (text: string): string => this.redaction.redact(text, set);
    return {
      ...input,
      label: redact(input.label),
      results: input.results.map((result) => this.redactCheck(result, set)),
      notifications: input.notifications.map((notification) => ({
        ...notification,
        webhook: redact(notification.webhook),
        reason: notification.reason === null ? null : redact(notification.reason),
      })),
      diagnostics: input.diagnostics.map((diagnostic) => this.redactDiagnostic(diagnostic, redact)),
    };
  }

  /**
   * Redacts one check result's strings: every step's label, reason, URL, excerpt, assertion text, extracted name,
   * log line and condition evidence. The check's `name` and `file` are kept, as {@link redact} keeps them.
   *
   * @param result - the check result as the run produced it.
   * @param set - the run's redaction set.
   * @returns the same result with its steps redacted.
   */
  redactCheck(result: IMonitorCheckResult, set: IRedactionSet): IMonitorCheckResult {
    const redact = (text: string): string => this.redaction.redact(text, set);
    return { ...result, steps: result.steps.map((step) => this.redactStep(step, redact)) };
  }

  /** One step's strings, redacted; `condition` and `isUnconverted` only where the step has them. */
  private redactStep(
    step: IMonitorStepResult,
    redact: (text: string) => string,
  ): IMonitorStepResult {
    return {
      index: step.index,
      label: redact(step.label),
      status: step.status,
      failure:
        step.failure === null
          ? null
          : { kind: step.failure.kind, reason: redact(step.failure.reason) },
      request:
        step.request === null
          ? null
          : { method: redact(step.request.method), url: redact(step.request.url) },
      response:
        step.response === null
          ? null
          : { ...step.response, excerpt: redact(step.response.excerpt) },
      assertions: step.assertions.map((assertion) => ({
        description: redact(assertion.description),
        status: assertion.status,
        expected: redact(assertion.expected),
        actual: redact(assertion.actual),
      })),
      extracted: step.extracted.map(redact),
      logLines: step.logLines.map(redact),
      scriptsRun: step.scriptsRun,
      scriptsPassed: step.scriptsPassed,
      ...(step.condition === undefined
        ? {}
        : { condition: this.redactCondition(step.condition, redact) }),
      ...(step.isUnconverted === undefined ? {} : { isUnconverted: step.isUnconverted }),
    };
  }

  /** A condition block's evidence, its resolved sides redacted; kept only on the block's own step (M17). */
  private redactCondition(
    condition: IConditionEvidence | null,
    redact: (text: string) => string,
  ): IConditionEvidence | null {
    if (condition === null) {
      return null;
    }
    return {
      ...condition,
      left: redact(condition.left),
      right: condition.right === null ? null : redact(condition.right),
    };
  }

  /** A diagnostic's message and fix, redacted. */
  private redactDiagnostic(diagnostic: IDiagnostic, redact: (text: string) => string): IDiagnostic {
    return {
      ...diagnostic,
      message: redact(diagnostic.message),
      fix: diagnostic.fix === null ? null : redact(diagnostic.fix),
    };
  }
}
