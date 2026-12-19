import type { IMonitorChannelConfig } from './interfaces/i-monitor-channel-config.js';
import type { IMonitorModuleParts } from './interfaces/i-monitor-module-parts.js';
import type { IAlertChannel } from './ports/alert-channel.port.js';
import { EmailAlertChannel } from './services/email.alert-channel.js';
import { SlackAlertChannel } from './services/slack.alert-channel.js';

/**
 * Builds the alert channel of one route (F48, M17 appendix §A.1, design §5.4): the one place a channel kind is mapped
 * to its adapter. Core's wiring and each runner bind `IMonitorModuleParts.alertChannels` to it over their own parts.
 *
 * @remarks
 * A kind adds one branch here and the adapters it needs to `parts`' `Pick`; the fan-out never changes. Slack and email
 * are built so far: a PagerDuty or webhook channel gets `null`, which the fan-out records as `notSent`, so no
 * channel pretends to deliver.
 *
 * @param _name - the channel's name in `config.yml`, or a check's own `slack:` reference.
 * @param config - the channel's config, holding exactly one kind key.
 * @param parts - the adapters the channels send through; a build with no `createMailTransport` has no email channel.
 * @returns the channel, or `null` when this build has no adapter for its kind.
 */
export function createAlertChannel(
  _name: string,
  config: IMonitorChannelConfig,
  parts: Pick<IMonitorModuleParts, 'slackNotifier'> &
    Partial<Pick<IMonitorModuleParts, 'createMailTransport'>>,
): IAlertChannel | null {
  if (config.slack !== undefined) {
    return new SlackAlertChannel(config.slack.webhook, parts.slackNotifier);
  }
  if (config.email !== undefined && parts.createMailTransport !== undefined) {
    return new EmailAlertChannel(config.email, parts.createMailTransport);
  }
  return null;
}
