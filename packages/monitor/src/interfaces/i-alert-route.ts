import type { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import type { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IMonitorChannelConfig } from './i-monitor-channel-config.js';

/**
 * One channel of a run and the selected checks routed to it (F48, M17 design §5.3, G-9): a check's own `slack:`
 * route, or a `monitors/config.yml` channel it names in `alerts:` or receives as a `default: true` channel.
 */
export interface IAlertRoute {
  /** The channel's name in `config.yml`; for a check's own `slack:` route, its `{{env.NAME}}` reference. */
  name: string;
  /** The channel's kind, from the one kind key its config holds. */
  kind: AlertChannelKind;
  /** The channel's config; a check's own route reads as `{ slack: { webhook } }`. */
  config: IMonitorChannelConfig;
  /** The checks routed to it, sorted by name. */
  checkNames: readonly string[];
  /** Each check's `notify`, parallel to `checkNames`. */
  notifyModes: readonly MonitorNotifyMode[];
}
