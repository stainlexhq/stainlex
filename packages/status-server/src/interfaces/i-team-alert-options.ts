import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusConfig, IStatusMailer, IStatusStore, LogLine } from '@stainlex/status';

/** What the server gives to have its team told (F50, design part 1 §3). */
export interface ITeamAlertOptions {
  /** Remembers what the team was told, over a restart. */
  store: IStatusStore;
  /** The parts of `status.yml` that are on. */
  config: Pick<IStatusConfig, 'adminUrl' | 'teamAlerts'>;
  /** Posts to Slack. */
  httpRequester: IHttpRequester;
  /** Sends the team's email; `null` when the `email` part is off. */
  mailer: IStatusMailer | null;
  /** Told, in one line, of a channel that failed. */
  reportFailure: (line: LogLine) => void;
}
