import type { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IMonitorScheduleConfig } from './i-monitor-schedule-config.js';
import type { IMonitorSlackRouteConfig } from './i-monitor-slack-route-config.js';
import type { IMonitorStepConfig } from './i-monitor-step-config.js';
import type { IUnconvertedSetting } from './i-unconverted-setting.js';

/**
 * A check file, `monitors/<name>.monitor.yml` (F48, appendix A.1).
 */
export interface IMonitorCheckFile {
  /** Unique, `/^[a-z0-9][a-z0-9-]*$/`. */
  name: string;
  /** What the check watches. */
  description?: string;
  /** A key of `environments.yml` or an SDK-model environment. */
  environment?: string;
  /** When the check runs. */
  schedule?: IMonitorScheduleConfig;
  /** When to post to Slack; defaults to failures. */
  notify?: MonitorNotifyMode;
  /** Where to post. */
  slack?: IMonitorSlackRouteConfig;
  /**
   * The `monitors/config.yml` channels the check alerts, by name (M17 appendix §A.5, G-9); each must exist. Without it
   * the check alerts every `default: true` channel; `alerts: []` alerts no channel, not even the default ones (ruling
   * R12). A `slack:` route and `alerts:` both apply.
   */
  alerts?: string[];
  /** Retries of a failed run, 0 to 3; defaults to 0. */
  retries?: number;
  /** The per-step timeout in milliseconds, 1 to 120000; defaults to 30000. */
  timeoutMs?: number;
  /** Variables available to every step. */
  variables?: Record<string, string>;
  /** The steps, 1 to 100. */
  steps: IMonitorStepConfig[];
  /**
   * The importer's markers for settings that did not convert (M17 design 2 §8.6, appendix §A.5), one entry each; the
   * loader raises one `Monitor/CheckUnconverted` Note for the list.
   */
  unconverted?: IUnconvertedSetting[];
}
