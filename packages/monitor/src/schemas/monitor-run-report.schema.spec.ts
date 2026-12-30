import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { monitorRunReportSchema } from './monitor-run-report.schema.js';

const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile<IMonitorRunReport>(
  monitorRunReportSchema,
);

/** A report as written before M17: none of `runId`, `location` or `heartbeat`. */
const oldReport: IMonitorRunReport = {
  schemaVersion: 1,
  label: 'monitor',
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:00:01.000Z',
  isFailing: false,
  checks: [],
  notifications: [],
  diagnostics: [],
};

describe('monitorRunReportSchema', () => {
  it('validates old reports', () => {
    expect(validate(oldReport), JSON.stringify(validate.errors)).toBe(true);
  });

  it('validates a report from before M22 and one with a check that was not run (F50 task 1704)', () => {
    const passed: IMonitorCheckResult = {
      name: 'cards',
      file: 'monitors/cards.monitor.yml',
      status: MonitorCheckStatus.passed,
      attempts: 1,
      maxAttempts: 1,
      durationMs: 5,
      steps: [],
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
    };
    const notRun = { ...passed, status: MonitorCheckStatus.notRun, attempts: 0 };
    for (const check of [passed, notRun]) {
      expect(validate({ ...oldReport, checks: [check] }), JSON.stringify(validate.errors)).toBe(
        true,
      );
    }
  });

  it('validates a report with the run identity and a heartbeat', () => {
    const report: IMonitorRunReport = {
      ...oldReport,
      runId: '01KC0000000000000000000000',
      location: 'eu-west',
      heartbeat: {
        status: HeartbeatStatus.notConfigured,
        url: '{{env.HEARTBEAT_URL}}',
        reason: null,
      },
    };
    expect(validate(report), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...report, heartbeat: null })).toBe(true);
  });

  it('refuses a run id that is not a string and a heartbeat with an unknown status', () => {
    expect(validate({ ...oldReport, runId: 7 })).toBe(false);
    expect(validate({ ...oldReport, heartbeat: { status: 'late', url: '', reason: null } })).toBe(
      false,
    );
  });

  it('validates a check result with and without description, schedule and alerts (ruling R35)', () => {
    const bare: IMonitorCheckResult = {
      name: 'cards',
      file: 'monitors/cards.monitor.yml',
      status: MonitorCheckStatus.passed,
      attempts: 1,
      maxAttempts: 1,
      durationMs: 5,
      steps: [],
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
    };
    const described: IMonitorCheckResult = {
      ...bare,
      description: 'Cards API',
      schedule: 'every 5m',
      alerts: ['oncall'],
    };
    expect(validate({ ...oldReport, checks: [bare] }), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...oldReport, checks: [described] }), JSON.stringify(validate.errors)).toBe(
      true,
    );
    expect(validate({ ...oldReport, checks: [{ ...bare, alerts: 'oncall' }] })).toBe(false);
    expect(validate({ ...oldReport, checks: [{ ...bare, schedule: 5 }] })).toBe(false);
  });
});
