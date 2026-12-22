import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { summariseRunOnce } from './run-once-summary.function.js';

/** A check result ending as `status`. */
function resultOf(name: string, status: MonitorCheckStatus): IMonitorCheckResult {
  return {
    name,
    file: `${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 1,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** A run report of the results, notifications and diagnostics given. */
function reportOf(
  checks: IMonitorCheckResult[],
  notifications: IMonitorRunReport['notifications'],
  diagnostics: IDiagnostic[],
): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'monitor',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:00.000Z',
    isFailing: false,
    checks,
    notifications,
    diagnostics,
  };
}

/** A delivery of a channel kind ending as `status`. */
function delivery(kind: AlertChannelKind, status: DeliveryStatus): IDeliveryResult {
  return {
    channel: kind,
    kind,
    event: AlertEventKind.run,
    checks: [],
    status,
    attempts: 1,
    httpStatus: null,
    reason: null,
    claimedBy: null,
  };
}

describe('summariseRunOnce', () => {
  it('folds a report into its summary', () => {
    const leaseHeld: IDiagnostic = {
      code: 'Monitor/RunLeaseHeld',
      severity: DiagnosticSeverity.warning,
      message: 'held',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
    const checks = [
      resultOf('a', MonitorCheckStatus.passed),
      resultOf('b', MonitorCheckStatus.failed),
      resultOf('c', MonitorCheckStatus.skipped),
    ];
    const notifications = [
      { webhook: 'one', status: MonitorNotificationStatus.sent, reason: null },
      { webhook: 'two', status: MonitorNotificationStatus.failed, reason: 'x' },
    ];
    expect(summariseRunOnce(reportOf(checks, notifications, []))).toEqual({
      checks: 3,
      failed: 1,
      messagesSent: 1,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(summariseRunOnce(reportOf([], [], [leaseHeld])).isLeaseHeld).toBe(true);
  });

  it('counts the failed deliveries of every channel kind', () => {
    const report: IMonitorRunReport = {
      ...reportOf([], [], []),
      deliveries: [
        delivery(AlertChannelKind.email, DeliveryStatus.failed),
        delivery(AlertChannelKind.webhook, DeliveryStatus.failed),
        delivery(AlertChannelKind.slack, DeliveryStatus.sent),
        delivery(AlertChannelKind.pagerduty, DeliveryStatus.notSent),
      ],
    };
    expect(summariseRunOnce(report).deliveriesFailed).toBe(2);
  });
});
