import type { IHttpRequester } from '@stainlex/monitor';
import type {
  IPublishSettings,
  IPublishTarget,
  IStatusConfig,
  IStatusStore,
  LogLine,
} from '@stainlex/status';

import type { TeamAlertService } from '../services/team-alert.service.js';

/** What the host gives to have the work of the server done (F50, design part 1 §1). */
export interface ITickLoopOptions
  extends Omit<IPublishSettings, 'pageId'>, Pick<IStatusConfig, 'heartbeatUrl'> {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** The public store: `publishTo` of `status.yml`. */
  target: IPublishTarget;
  /** Tells the team of a part that stops or is back. */
  alerts: TeamAlertService;
  /** Sends the heartbeat. */
  httpRequester: IHttpRequester;
  /** Told, in one line, of whatever failed. */
  reportFailure: (line: LogLine) => void;
}
