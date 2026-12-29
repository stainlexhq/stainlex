import type { IDiagnostic } from '@stainlex/diagnostics';

import {
  environmentVariableMissingCode,
  parseEnvironmentVariableMissingName,
} from '../constants/environment-variable-missing.constant.js';
import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { FailureClass } from '../enums/failure-class.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckExplanation } from '../interfaces/i-check-explanation.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorExplanation } from '../interfaces/i-monitor-explanation.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import { describeAssertionFailure } from './assertion-failure-text.function.js';
import { describeSkippedBlocks } from './condition-skip-text.function.js';

/** The failure kinds a step reports before or instead of its assertions, and the class each maps to. */
const classByFailureKind: Readonly<Record<MonitorFailureKind, FailureClass>> = {
  [MonitorFailureKind.assertion]: FailureClass.assertion,
  [MonitorFailureKind.timeout]: FailureClass.timeout,
  [MonitorFailureKind.checkTimeout]: FailureClass.timeout,
  [MonitorFailureKind.network]: FailureClass.network,
  [MonitorFailureKind.unresolvedVariable]: FailureClass.unresolvedVariable,
  [MonitorFailureKind.script]: FailureClass.script,
  [MonitorFailureKind.configuration]: FailureClass.configuration,
};

/**
 * Explains the failed checks of a run report by fixed rules, with no model (F48, design §12): what failed, the
 * evidence, the likely class and the next command.
 */
export class MonitorExplainService {
  /**
   * Explains each failed or skipped check of a report.
   *
   * @remarks
   * A failed check is classed from its first failed step: a step failure by its kind, otherwise its first failed
   * assertion (`matchesSchema` is `schemaDrift`, a `status` source is `status`, any other is `assertion`). A skipped
   * check is `configuration`; one skipped for an unset `{{env.NAME}}` is told to set that variable, by name only.
   * A report whose checks all passed explains nothing.
   *
   * @param report - a `--format json` run report.
   * @returns one explanation per check that failed or was skipped, in the report's order, and the deliveries that failed.
   */
  explain(report: IMonitorRunReport): IMonitorExplanation {
    return {
      checks: report.checks
        .filter(
          ({ status }) =>
            status === MonitorCheckStatus.failed || status === MonitorCheckStatus.skipped,
        )
        .map((check) =>
          check.status === MonitorCheckStatus.skipped
            ? this.explainSkipped(check, report.diagnostics)
            : this.explainFailed(check),
        ),
      failedDeliveries: (report.deliveries ?? []).filter(
        ({ status }) => status === DeliveryStatus.failed,
      ),
    };
  }

  /** Explains a check that did not run: its pre-flight diagnostics say why. */
  private explainSkipped(
    check: IMonitorCheckResult,
    diagnostics: readonly IDiagnostic[],
  ): ICheckExplanation {
    const own = diagnostics.filter(({ location }) => location.config?.file === check.file);
    const names = own
      .filter(({ code }) => code === environmentVariableMissingCode)
      .map(({ message }) => parseEnvironmentVariableMissingName(message))
      .filter((name): name is string => name !== undefined);
    const evidence = own.map(({ code, message }) => `${code}: ${message}`);
    if (names.length === 0) {
      return {
        check: check.name,
        failureClass: FailureClass.configuration,
        summary: 'the check was skipped',
        evidence,
        nextCommand: this.rerun(check),
      };
    }
    return {
      check: check.name,
      failureClass: FailureClass.configuration,
      summary: `the check was skipped: not set in the environment: ${names.join(', ')}`,
      evidence,
      nextCommand: `${names.map((name) => `${name}=<value>`).join(' ')} stainlex monitor run ${check.name} --format json`,
    };
  }

  /**
   * Explains a check that failed, from the first step that failed; its evidence ends with a line per condition block
   * that did not hold (M17), so the steps it skipped are not taken for missing.
   */
  private explainFailed(check: IMonitorCheckResult): ICheckExplanation {
    const step = check.steps.find(({ status }) => status === MonitorStepStatus.failed);
    if (step === undefined) {
      return {
        check: check.name,
        failureClass: FailureClass.assertion,
        summary: 'the check failed, and its report holds no failed step',
        evidence: [],
        nextCommand: this.rerun(check),
      };
    }
    const assertion = step.assertions.find(({ status }) => status === MonitorStepStatus.failed);
    const failureClass = this.classify(step, assertion);
    return {
      check: check.name,
      failureClass,
      summary: `step ${step.index} "${step.label}" failed: ${this.describeFailure(step, assertion)}`,
      evidence: [...this.collectEvidence(step, assertion), ...describeSkippedBlocks(check.steps)],
      nextCommand: this.rerun(check),
    };
  }

  /** The class of a failed step: its failure kind, else its first failed assertion. */
  private classify(
    step: IMonitorStepResult,
    assertion: IMonitorAssertionResult | undefined,
  ): FailureClass {
    if (step.failure !== null && step.failure.kind !== MonitorFailureKind.assertion) {
      return classByFailureKind[step.failure.kind];
    }
    if (assertion?.description === matchesSchemaDescription) {
      return FailureClass.schemaDrift;
    }
    return assertion?.description.startsWith(`${AssertionSource.status} `) === true
      ? FailureClass.status
      : FailureClass.assertion;
  }

  /** The one line saying what failed: the step's failure reason, else the assertion's expected and actual. */
  private describeFailure(
    step: IMonitorStepResult,
    assertion: IMonitorAssertionResult | undefined,
  ): string {
    if (step.failure !== null && step.failure.kind !== MonitorFailureKind.assertion) {
      return step.failure.reason;
    }
    return assertion === undefined
      ? 'an assertion did not hold'
      : describeAssertionFailure(assertion);
  }

  /** The report lines that show the failure: the failure, the failed assertions and the response status. */
  private collectEvidence(
    step: IMonitorStepResult,
    assertion: IMonitorAssertionResult | undefined,
  ): string[] {
    const evidence: string[] = [];
    if (step.failure !== null) {
      evidence.push(`${step.failure.kind}: ${step.failure.reason}`);
    }
    for (const failed of step.assertions.filter(
      ({ status }) => status === MonitorStepStatus.failed,
    )) {
      evidence.push(describeAssertionFailure(failed));
    }
    if (step.response !== null && assertion !== undefined) {
      evidence.push(`response status ${step.response.status}`);
    }
    return evidence;
  }

  /** The command that runs the failed check again with the report as JSON. */
  private rerun(check: IMonitorCheckResult): string {
    return `stainlex monitor run ${check.name} --format json`;
  }
}
