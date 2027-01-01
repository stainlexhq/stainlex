import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import {
  buildEnvironmentVariableMissingMessage,
  environmentVariableMissingCode,
  parseEnvironmentVariableMissingName,
} from '../constants/environment-variable-missing.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { FailureClass } from '../enums/failure-class.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepFailure } from '../interfaces/i-monitor-step-failure.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import { MonitorExplainService } from './monitor-explain.service.js';

const explainer = new MonitorExplainService();

/** A failed assertion. */
function failedAssertion(description: string): IMonitorAssertionResult {
  return { description, status: MonitorStepStatus.failed, expected: 'equals 200', actual: '404' };
}

/** A failed step with the failure and assertions given. */
function failedStep(
  failure: IMonitorStepFailure | null,
  assertions: IMonitorAssertionResult[],
): IMonitorStepResult {
  return {
    index: 1,
    label: 'GET /pets',
    status: MonitorStepStatus.failed,
    failure,
    request: null,
    response: null,
    assertions,
    extracted: [],
    logLines: [],
    scriptsRun: 0,
    scriptsPassed: 0,
  };
}

/** A check result of the status and steps given. */
function checkOf(status: MonitorCheckStatus, steps: IMonitorStepResult[]): IMonitorCheckResult {
  return {
    name: 'pets',
    file: 'monitors/pets.monitor.yml',
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 5,
    steps,
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** A report of the checks and diagnostics given. */
function reportOf(
  checks: IMonitorCheckResult[],
  diagnostics: IDiagnostic[] = [],
): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'nightly',
    startedAt: '2026-12-11T10:00:00.000Z',
    finishedAt: '2026-12-11T10:00:05.000Z',
    isFailing: checks.some(({ status }) => status !== MonitorCheckStatus.passed),
    checks,
    notifications: [],
    diagnostics,
  };
}

describe('MonitorExplainService (F48, task 971)', () => {
  it('classes a matchesSchema failure as schemaDrift', () => {
    const [explanation] = explainer.explain(
      reportOf([
        checkOf(MonitorCheckStatus.failed, [failedStep(null, [failedAssertion('matchesSchema')])]),
      ]),
    ).checks;
    expect(explanation?.failureClass).toBe(FailureClass.schemaDrift);
    expect(explanation?.nextCommand).toBe('stainlex monitor run pets --format json');
  });

  it('summarises a failed matchesSchema without expected matchesSchema', () => {
    const schemaError = 'at /total: expected number, got "84.00"';
    const [explanation] = explainer.explain(
      reportOf([
        checkOf(MonitorCheckStatus.failed, [
          failedStep(null, [
            {
              description: 'matchesSchema',
              status: MonitorStepStatus.failed,
              expected: 'matchesSchema',
              actual: schemaError,
            },
          ]),
        ]),
      ]),
    ).checks;
    expect(explanation?.summary).toBe(`step 1 "GET /pets" failed: matchesSchema: ${schemaError}`);
    expect(explanation?.evidence).toContain(`matchesSchema: ${schemaError}`);
    expect(JSON.stringify(explanation)).not.toContain('expected matchesSchema');
  });

  it('classes a refused connection as network', () => {
    const failure = { kind: MonitorFailureKind.network, reason: 'connection refused' };
    const [explanation] = explainer.explain(
      reportOf([checkOf(MonitorCheckStatus.failed, [failedStep(failure, [])])]),
    ).checks;
    expect(explanation?.failureClass).toBe(FailureClass.network);
    expect(explanation?.evidence).toEqual(['network: connection refused']);
  });

  it('classes a status assertion as status and any other as assertion', () => {
    const classes = ['status equals 200', 'json $.id equals 1'].map(
      (description) =>
        explainer.explain(
          reportOf([
            checkOf(MonitorCheckStatus.failed, [failedStep(null, [failedAssertion(description)])]),
          ]),
        ).checks[0]?.failureClass,
    );
    expect(classes).toEqual([FailureClass.status, FailureClass.assertion]);
  });

  /** The diagnostic pre-flight raises for one unset variable of the pets check. */
  function missingDiagnostic(name: string): IDiagnostic {
    return {
      code: environmentVariableMissingCode,
      severity: DiagnosticSeverity.error,
      message: buildEnvironmentVariableMissingMessage('pets', name),
      location: {
        spec: null,
        config: { file: 'monitors/pets.monitor.yml', line: 1, column: 1, keyPath: '' },
        surface: null,
      },
      target: null,
      fix: null,
    };
  }

  it('suggests setting the missing env var', () => {
    const [explanation] = explainer.explain(
      reportOf([checkOf(MonitorCheckStatus.skipped, [])], [missingDiagnostic('PETS_TOKEN')]),
    ).checks;
    expect(explanation?.failureClass).toBe(FailureClass.configuration);
    expect(explanation?.nextCommand).toBe(
      'PETS_TOKEN=<value> stainlex monitor run pets --format json',
    );
  });

  it('names every missing env var in the summary and the next command', () => {
    const [explanation] = explainer.explain(
      reportOf(
        [checkOf(MonitorCheckStatus.skipped, [])],
        [missingDiagnostic('PETS_TOKEN'), missingDiagnostic('PETS_HOST')],
      ),
    ).checks;
    expect(explanation?.summary).toContain('PETS_TOKEN, PETS_HOST');
    expect(explanation?.nextCommand).toBe(
      'PETS_TOKEN=<value> PETS_HOST=<value> stainlex monitor run pets --format json',
    );
  });

  it('reads back the name the message builder wrote', () => {
    expect(
      parseEnvironmentVariableMissingName(buildEnvironmentVariableMissingMessage('a "b" c', 'X_1')),
    ).toBe('X_1');
    expect(
      parseEnvironmentVariableMissingName(
        buildEnvironmentVariableMissingMessage('pets', 'X_2', 'environments.my stage.baseUrl'),
      ),
    ).toBe('X_2');
  });

  it('explains a passing report as nothing to do', () => {
    expect(explainer.explain(reportOf([checkOf(MonitorCheckStatus.passed, [])]))).toEqual({
      checks: [],
      failedDeliveries: [],
    });
  });

  it('names the deliveries that failed, even when every check passed', () => {
    const failed: IDeliveryResult = {
      channel: 'oncall',
      kind: AlertChannelKind.email,
      event: AlertEventKind.run,
      checks: ['pets'],
      status: DeliveryStatus.failed,
      attempts: 3,
      httpStatus: null,
      reason: 'the SMTP relay refused the message',
      claimedBy: null,
    };
    const report = {
      ...reportOf([checkOf(MonitorCheckStatus.passed, [])]),
      deliveries: [failed, { ...failed, channel: 'team', status: DeliveryStatus.sent }],
    };
    expect(explainer.explain(report).failedDeliveries).toEqual([failed]);
  });
});
