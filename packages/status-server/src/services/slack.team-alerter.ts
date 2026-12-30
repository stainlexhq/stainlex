import type { ISlackNotifier } from '@stainlex/monitor';
import { StatusConfigPart, toSafeText } from '@stainlex/status';

import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertOutcome } from '../interfaces/i-team-alert-outcome.js';
import type { ITeamAlerter } from '../ports/team-alerter.port.js';
import { toSlackLink, toSlackText } from './slack-alert-text.function.js';

/** The longest title in Slack, in characters. */
const maximumTitleLength = 150;

/** The longest text in Slack, in characters: what a phone shows without much scrolling. */
const maximumTextLength = 600;

/**
 * Tells the team through a Slack webhook (F50, design part 1 §3), with the monitor's notifier.
 *
 * @remarks
 * The webhook's address is a secret: whoever has it can post. It is in no outcome.
 */
export class SlackTeamAlerter implements ITeamAlerter {
  readonly channel = 'slack';

  readonly part = StatusConfigPart.slackAlerts;

  /**
   * @param notifier - makes one POST, with its own time limit.
   * @param webhookUrl - `teamAlerts.slackWebhook` of `status.yml`.
   */
  constructor(
    private readonly notifier: ISlackNotifier,
    private readonly webhookUrl: string,
  ) {}

  /** {@inheritDoc ITeamAlerter.tell} */
  async tell(alert: ITeamAlert): Promise<ITeamAlertOutcome> {
    const { isDelivered, reason } = await this.notifier.post(
      { webhookUrl: this.webhookUrl, body: { text: this.renderText(alert), attachments: [] } },
      new AbortController().signal,
    );
    return isDelivered
      ? { isDelivered, reason: null }
      : { isDelivered, reason: toSafeText(reason ?? 'not delivered', [this.webhookUrl]) };
  }

  /** @returns what happened, the rest, and the link, each on its own line. */
  private renderText({ title, text, link }: ITeamAlert): string {
    const oneLineTitle = title.replace(/\s+/g, ' ');
    return [
      `${teamAlertWords.source}: ${toSlackText(oneLineTitle, maximumTitleLength)}`,
      toSlackText(text, maximumTextLength),
      link === null ? '' : toSlackLink(link, teamAlertWords.openLink),
    ]
      .filter((line) => line !== '')
      .join('\n');
  }
}
