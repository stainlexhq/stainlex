import type { ILoadedSchedule } from './i-loaded-schedule.js';
import type { IMonitorRunReport } from './i-monitor-run-report.js';
import type { IMonitorState } from './i-monitor-state.js';
import type { IRedactionSet } from './i-redaction-set.js';

/**
 * What one write of the status feed is built from (F50, appendix 2 §G).
 */
export interface IStatusFeedSource {
  /** The run's redacted report, over every check or those that have ended. */
  report: IMonitorRunReport;
  /** The run's id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** The state the run leaves, whose outages the feed repeats. */
  nextState: IMonitorState;
  /** Whether the run could not read the state, so `nextState` holds none of the earlier outages. */
  isStateUnreadable: boolean;
  /** The names of the checks the directory holds now: a check that is gone leaves the feed. */
  loadedCheckNames: readonly string[];
  /** The schedules of those checks, by name; a check without one is not in it. */
  schedulesByCheck: ReadonlyMap<string, ILoadedSchedule>;
  /** Locations that must fail a check; `null` when `config.yml` has an Error, and the feed keeps what it said. */
  minFailingLocations: number | null;
  /** How often the runner starts a run; `null` when it is not known. */
  runnerIntervalMs: number | null;
  /** The run's secrets: a host name that came from one is left out. */
  redactionSet: IRedactionSet;
  /** When the feed is written. */
  writtenAt: Date;
  /** Whether the run's checks have ended. */
  isRunFinished: boolean;
}
