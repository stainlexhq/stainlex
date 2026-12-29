import type { ILoadedCheck } from './i-loaded-check.js';
import type { ILoadedSchedule } from './i-loaded-schedule.js';
import type { IMonitorRunRequest } from './i-monitor-run-request.js';
import type { IMonitorSettingsFile } from './i-monitor-settings-file.js';
import type { IMonitorState } from './i-monitor-state.js';
import type { IQuorumOutcome } from './i-quorum-outcome.js';
import type { IRunWriteProgress } from './i-run-write-progress.js';
import type { ISlackRunLinks } from './i-slack-run-links.js';
import type { RunDeadlineService } from '../services/run-deadline.service.js';

/**
 * What `MonitorRunService` resolved before the checks ran and reads again after them, for design §5 steps 6–8 and
 * the report file: transitions, notify, the state write (F48, task 941).
 */
export interface IRunCompletionScope {
  /** The run's request. */
  request: IMonitorRunRequest;
  /** The checks that ran, after `names…` and `--due`, in load order. */
  selected: readonly ILoadedCheck[];
  /** The names of every check the directory holds, those this run left out included, for the status feed. */
  loadedCheckNames: readonly string[];
  /** The schedules of those checks, by name; a check without one is not in it. */
  schedulesByCheck: ReadonlyMap<string, ILoadedSchedule>;
  /** The state the previous run left; empty when the file was missing or unreadable. */
  previous: IMonitorState;
  /** The store's revision of that state, which the state write passes back; `null` for the file store. */
  previousRevision: string | null;
  /**
   * Whether the store could not be read (`IMonitorStateRead.isAccessFailure`), so `previous` is a stand-in: the run keeps the stored state as it is rather
   * than overwrite it with one built on nothing.
   */
  isStateUnreadable: boolean;
  /** `monitors/config.yml`, whose channels the checks alert besides their own `slack:` route; `{}` without one. */
  settings: IMonitorSettingsFile;
  /** Whether `config.yml` has an Error: `settings` is then a stand-in, so no routing is trusted to trim state. */
  isSettingsInvalid: boolean;
  /** The run's links, runner and environment, and its redaction set: every resolved secret of the selected checks. */
  links: ISlackRunLinks;
  /**
   * What the quorum settled for the run's checks (M17 design 2 §7.5), set after the checks ran and before the alerts;
   * absent or `null` when no quorum applies, and every channel alerts as before M17.
   */
  quorum?: IQuorumOutcome | null;
  /** When the run must stop its alerts (F50, appendix 2 §G); absent when its host sets no time limit. */
  deadline?: RunDeadlineService | undefined;
  /** What the run has written while its checks ran (F50, appendix 2 §G); absent when it has written nothing. */
  progress?: IRunWriteProgress;
}
