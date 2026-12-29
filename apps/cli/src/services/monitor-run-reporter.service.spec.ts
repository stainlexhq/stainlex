import { type IMonitorRunReport, MonitorCheckStatus } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { OutputFormat } from '../enums/output-format.enum.js';
import { CapturingReporter } from './cli-program.spec-support.js';
import { MonitorRunReporterService } from './monitor-run-reporter.service.js';

describe('MonitorRunReporterService', () => {
  it('prints a check the run did not reach as NOT RUN and counts it apart (F50 task 1704)', () => {
    const reporter = new CapturingReporter();
    const report: IMonitorRunReport = {
      schemaVersion: 1,
      label: 'monitor',
      startedAt: '2026-12-29T10:00:00.000Z',
      finishedAt: '2026-12-29T10:03:05.000Z',
      isFailing: false,
      checks: [
        {
          name: 'orders',
          file: 'monitors/orders.monitor.yml',
          status: MonitorCheckStatus.notRun,
          attempts: 0,
          maxAttempts: 1,
          durationMs: 0,
          steps: [],
          recovered: false,
          missedRuns: 0,
          overlapSkipped: 0,
        },
      ],
      notifications: [],
      diagnostics: [],
    };
    new MonitorRunReporterService(reporter).reportRun(report, OutputFormat.pretty, {
      debug: false,
      verbose: false,
    });
    expect(reporter.stdout).toBe(
      'NOT RUN orders (0 ms)\nRun incomplete: 0 of 1 checks passed, 0 failed, 0 skipped, 1 not run; Slack: 0 sent, 0 failed\n',
    );
    const failing = { ...report, isFailing: true };
    new MonitorRunReporterService(reporter).reportRunLine(failing, OutputFormat.pretty);
    expect(reporter.stdout).toContain('Run failed: 0 of 1 checks passed');
  });
});
