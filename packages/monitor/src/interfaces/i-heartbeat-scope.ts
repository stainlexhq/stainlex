import type { IMonitorHeartbeatConfig } from './i-monitor-heartbeat-config.js';
import type { IRedactionSet } from './i-redaction-set.js';

/**
 * What one heartbeat ping is resolved from (F48, M17 design 2 §6.3): the user's URLs, whether the monitor itself is
 * impaired, and where the URLs and the secrets to redact come from.
 */
export interface IHeartbeatScope {
  /** `config.yml`'s `heartbeat:`; unset when the file sets none, and nothing is pinged then. */
  config?: IMonitorHeartbeatConfig;
  /**
   * Whether the monitor itself is impaired (a failed delivery, a `Monitor/*` Error, an unwritable state or history),
   * so `failUrl` is pinged instead of `url`. A failing check is not an impairment.
   */
  isImpaired: boolean;
  /** The environment the `{{env.NAME}}` references resolve from. */
  environment: Readonly<Record<string, string>>;
  /** The run's secrets, removed from a failure's reason besides the heartbeat URL itself. */
  redactionSet: IRedactionSet;
}
