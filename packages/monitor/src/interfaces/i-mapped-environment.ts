import type { IMonitorChannelConfig } from './i-monitor-channel-config.js';
import type { IMonitorCheckFile } from './i-monitor-check-file.js';
import type { IMonitorEnvironmentConfig } from './i-monitor-environment-config.js';

/**
 * A Runscope test environment mapped with its shared environment merged under it (mapping page sections 5, 7 and
 * 9): its entry of `environments.yml` and the check-file fields its run and notification settings become.
 */
export interface IMappedEnvironment {
  /** The `environments.yml` key and the check's `environment`: the Runscope name, else its id. */
  name: string;
  /** The entry of `environments.yml`. Variables are as written: `ImportSecretService.moveSecrets` runs next. */
  environment: IMonitorEnvironmentConfig;
  /** `retries`, `notify`, `slack` and `alerts` for each check run in this environment; a key is absent when not set. */
  checkSettings: Pick<IMonitorCheckFile, 'retries' | 'notify' | 'slack' | 'alerts'>;
  /** The alert channels its notification settings become, by name; every name is in `checkSettings.alerts`. */
  channels: Record<string, IMonitorChannelConfig>;
}
