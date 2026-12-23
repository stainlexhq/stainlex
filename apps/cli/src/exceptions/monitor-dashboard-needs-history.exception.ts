import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a dashboard is asked for without a run history (F48 M17, design §4.7): `--dashboard` or
 * `STAINLEX_MONITOR_DASHBOARD` is set and neither `--history` nor `STAINLEX_MONITOR_HISTORY` is.
 *
 * @remarks
 * Exit `2`, invalid usage: the dashboard is built from the history, so nothing would be written. Nothing runs.
 */
export class MonitorDashboardNeedsHistoryException extends DomainException {
  readonly code = 'dashboardNeedsHistory';

  readonly exitCode = 2;

  constructor() {
    super(
      'A dashboard is built from the run history: give --history (or STAINLEX_MONITOR_HISTORY) with --dashboard (or STAINLEX_MONITOR_DASHBOARD).',
    );
  }
}
