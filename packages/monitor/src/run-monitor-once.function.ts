import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  daemonReportsKept,
  defaultRunLabel,
  reportFileUnwritableCode,
  runLeaseHeldCode,
  serverlessRunnerIntervalMs,
} from './constants/monitor-defaults.constant.js';
import type { IMonitorRunOnceRequest } from './interfaces/i-monitor-run-once-request.js';
import type { IMonitorRunReport } from './interfaces/i-monitor-run-report.js';
import type { IMonitorRunnerParts } from './interfaces/i-monitor-runner-parts.js';
import { createMonitorRunner } from './monitor-run.wiring.js';
import { CheckFileDiagnosticService } from './services/check-file-diagnostic.service.js';
import { requireMonitorLocation } from './services/monitor-location.function.js';
import { RunReportService } from './services/run-report.service.js';
import { createRunId } from './services/run-id.function.js';
import { toRunReportName } from './services/run-report-name.function.js';

/**
 * Runs the due checks once, for every runtime (F48, M16 appendix §A.2): the CLI's `monitor serve`, Lambda, Workers and
 * Cloud Run all call this.
 *
 * @param request - the check directory, the state path, the report directory, the environment and the runner label.
 * @param parts - the bound ports, with the run lease and the random source that names its holder.
 * @param signal - interrupts the run, as for `MonitorRunService.run`.
 * @returns the run's report. When another run holds the lease, a report with no results and a `Monitor/RunLeaseHeld`
 *   Warning: nothing ran, nothing was posted and nothing was written.
 * @remarks
 * A `giveBack` that fails is ignored, so it never replaces the run's error or discards a finished report.
 *
 * @throws MonitorLocationInvalidException when the request's location is outside the pattern; nothing has run then.
 * @throws what the run throws (`MonitorCheckUnknownException` aside, which `names: []` rules out); the lease is given
 *   back first.
 */
export async function runMonitorOnce(
  request: IMonitorRunOnceRequest,
  parts: IMonitorRunnerParts,
  signal: AbortSignal,
): Promise<IMonitorRunReport> {
  const startedAt = parts.clock.now();
  const draw = (): string => Math.floor(parts.random.nextFloat() * 2 ** 32).toString(16);
  requireMonitorLocation(request.location);
  const holder = `${request.runnerLabel}-${draw()}${draw()}`;
  if (!(await parts.runLease.take(holder, startedAt))) {
    return buildLeaseHeldReport(request, startedAt, createRunId(startedAt, parts.random));
  }
  try {
    const { reportDirectory } = request;
    const report = await createMonitorRunner(parts).run(
      {
        checkDirectory: request.checkDirectory,
        statePath: request.statePath,
        environmentName: request.environmentName,
        location: request.location,
        label: request.label,
        history: request.history,
        dashboard: request.dashboard,
        includesDashboardExcerpts: request.includesDashboardExcerpts,
        concurrency: request.concurrency,
        hostTimeLimitMs: request.hostTimeLimitMs,
        runnerIntervalMs: serverlessRunnerIntervalMs,
        isNotifying: true,
        repositoryRoot: request.checkDirectory,
        environment: request.environment,
        runnerLabel: request.runnerLabel,
        buildSource: request.buildSource,
        names: [],
        isDueOnly: true,
        reportPath:
          reportDirectory === null ? null : `${reportDirectory}/${toRunReportName(startedAt)}`,
        overlapSkippedByName: new Map(),
      },
      signal,
    );
    const isReportWritten = !report.diagnostics.some(
      ({ code }) => code === reportFileUnwritableCode,
    );
    if (reportDirectory !== null && isReportWritten) {
      await parts.reportStore.prune(reportDirectory, daemonReportsKept);
    }
    return report;
  } finally {
    // A failed give-back must not hide the run's own error or lose its report; a lease expires on its own.
    await parts.runLease.giveBack(holder).catch(() => undefined);
  }
}

/** The report of a run another run's lease kept from starting: no results, and the one Warning naming the lease. */
function buildLeaseHeldReport(
  request: IMonitorRunOnceRequest,
  startedAt: Date,
  runId: string,
): IMonitorRunReport {
  return new RunReportService().buildReport({
    runId,
    location: request.location,
    label: request.label ?? defaultRunLabel,
    startedAt,
    finishedAt: startedAt,
    results: [],
    notifications: [],
    diagnostics: [
      new CheckFileDiagnosticService(new KeyPathService()).build(
        runLeaseHeldCode,
        DiagnosticSeverity.warning,
        'Another run of this monitor holds the run lease, so this run did nothing.',
        { file: request.checkDirectory, line: 1, column: 1, keyPath: '' },
      ),
    ],
  });
}
