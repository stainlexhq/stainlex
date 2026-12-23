import { describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import { RunReportService } from './run-report.service.js';

const reports = new RunReportService();

/** A check result with one passed step. */
function resultOf(
  name: string,
  status: MonitorCheckStatus,
  durationMs: number,
): IMonitorCheckResult {
  return {
    name,
    file: `monitors/${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** A report input of the results given, with no notification and no diagnostic. */
function inputOf(results: readonly IMonitorCheckResult[]): IRunReportInput {
  return {
    label: 'nightly',
    startedAt: new Date('2026-12-11T10:00:00.000Z'),
    finishedAt: new Date('2026-12-11T10:00:05.000Z'),
    results,
    notifications: [],
    diagnostics: [],
  };
}

describe('RunReportService (F48, task 936)', () => {
  it('writes ISO instants, sorts checks by name and passes a run of passed checks', () => {
    const report = reports.buildReport(
      inputOf([
        resultOf('zeta', MonitorCheckStatus.passed, 5),
        resultOf('alpha', MonitorCheckStatus.passed, 7),
      ]),
    );
    expect(report.startedAt).toBe('2026-12-11T10:00:00.000Z');
    expect(report.finishedAt).toBe('2026-12-11T10:00:05.000Z');
    expect(report.checks.map(({ name }) => name)).toEqual(['alpha', 'zeta']);
    expect(report.isFailing).toBe(false);
  });

  it('sets isFailing for a skipped check', () => {
    const report = reports.buildReport(inputOf([resultOf('a', MonitorCheckStatus.skipped, 0)]));
    expect(report.isFailing).toBe(true);
  });

  it('sets isFailing for a failed delivery', () => {
    const report = reports.buildReport({
      ...inputOf([resultOf('a', MonitorCheckStatus.passed, 1)]),
      notifications: [
        {
          webhook: '{{env.SLACK_URL}}',
          status: MonitorNotificationStatus.failed,
          reason: 'HTTP 500',
        },
      ],
    });
    expect(report.isFailing).toBe(true);
  });

  it('computes p95 by nearest rank', () => {
    const results = Array.from({ length: 20 }, (_, index) =>
      resultOf(`c${index}`, MonitorCheckStatus.passed, (index + 1) * 10),
    );
    expect(reports.p95Ms(results)).toBe(190);
    expect(reports.p95Ms(results.slice(0, 1))).toBe(10);
    expect(reports.p95Ms([resultOf('s', MonitorCheckStatus.skipped, 0)])).toBeNull();
    expect(reports.p95Ms([])).toBeNull();
  });

  it('redacts every string of the input', () => {
    const secret = 'sk-live-0123456789abcdef';
    const result: IMonitorCheckResult = {
      ...resultOf('a', MonitorCheckStatus.failed, 1),
      steps: [
        {
          index: 1,
          label: `GET ${secret}`,
          status: MonitorStepStatus.failed,
          failure: { kind: MonitorFailureKind.network, reason: `refused ${secret}` },
          request: { method: 'GET', url: `http://127.0.0.1/?k=${secret}` },
          response: { status: 401, timeMs: 1, sizeBytes: 2, excerpt: secret },
          assertions: [
            {
              description: secret,
              status: MonitorStepStatus.failed,
              expected: secret,
              actual: secret,
            },
          ],
          extracted: [],
          logLines: [secret],
          scriptsRun: 1,
          scriptsPassed: 0,
        },
      ],
    };
    const redacted = reports.redact(
      {
        ...inputOf([result]),
        notifications: [
          {
            webhook: '{{env.SLACK_URL}}',
            status: MonitorNotificationStatus.failed,
            reason: secret,
          },
        ],
      },
      { secrets: [{ name: 'API_KEY', value: secret }] },
    );
    const text = JSON.stringify(reports.buildReport(redacted));
    expect(text).not.toContain(secret);
    expect(text).toContain('{{env.API_KEY}}');
  });

  it('keeps the check name and file, the keys routing and state join on, as written', () => {
    const redacted = reports.redact(
      inputOf([resultOf('prod-users', MonitorCheckStatus.failed, 1)]),
      {
        secrets: [{ name: 'STAGE', value: 'prod' }],
      },
    );
    expect(redacted.results[0]?.name).toBe('prod-users');
    expect(redacted.results[0]?.file).toBe('monitors/prod-users.monitor.yml');
  });

  it('fails the run when any channel fails', () => {
    const delivery: IDeliveryResult = {
      channel: 'incident-hook',
      kind: AlertChannelKind.webhook,
      event: AlertEventKind.failed,
      checks: ['a'],
      status: DeliveryStatus.failed,
      attempts: 3,
      httpStatus: 503,
      reason: 'The webhook answered HTTP 503',
      claimedBy: null,
    };
    const passed = inputOf([resultOf('a', MonitorCheckStatus.passed, 1)]);

    const failing = reports.buildReport({ ...passed, deliveries: [delivery] });
    const sent = reports.buildReport({
      ...passed,
      deliveries: [{ ...delivery, status: DeliveryStatus.sent, reason: null }],
    });

    expect(failing.isFailing).toBe(true);
    expect(failing.notifications).toEqual([]);
    expect(failing.deliveries).toEqual([delivery]);
    expect(sent.isFailing).toBe(false);
    expect(reports.buildReport(passed)).not.toHaveProperty('deliveries');
  });
});
