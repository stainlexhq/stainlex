import type { IMonitorCheckState } from './i-monitor-check-state.js';

/**
 * The state file, `--state` (default `.stainlex/monitor-state.json`; F48, appendix C.1, design §7).
 *
 * @remarks
 * Names, times and statuses only: no secret and no response body. Written after delivery, whatever its result
 * (decision U-7), and every 15 s while the checks of a long run still go; Ajv-validated on read; a file that does not validate is treated as empty.
 */
export interface IMonitorState {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /** One entry per check that has run, sorted by name. */
  checks: IMonitorCheckState[];
  /**
   * The id of the run that wrote this while its checks still ran (F50, appendix 2 §G): that run is going, or it died.
   * Absent in the state a run leaves at its end.
   */
  unfinishedRunId?: string;
}
