import type { IMonitorChannelConfig } from './i-monitor-channel-config.js';
import type { IMonitorHeartbeatConfig } from './i-monitor-heartbeat-config.js';
import type { IMonitorHistoryConfig } from './i-monitor-history-config.js';
import type { IMonitorQuorumConfig } from './i-monitor-quorum-config.js';

/**
 * The optional settings file, `monitors/config.yml` (F48, M17 appendix §B, design §3.3, G-2). Every key is
 * optional; an absent file is `{}`, which is today's behaviour.
 */
export interface IMonitorSettingsFile {
  /** The alert channels, by name; a name follows the check-name pattern. */
  channels?: Record<string, IMonitorChannelConfig>;
  /** The heartbeat URLs. */
  heartbeat?: IMonitorHeartbeatConfig;
  /** The run-history retention. */
  history?: IMonitorHistoryConfig;
  /** The multi-location alert quorum. */
  quorum?: IMonitorQuorumConfig;
}
