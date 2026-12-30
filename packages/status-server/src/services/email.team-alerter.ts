import {
  type IStatusMailer,
  type IStatusMailOutcome,
  StatusConfigPart,
  StatusMailVerdict,
} from '@stainlex/status';

import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertOutcome } from '../interfaces/i-team-alert-outcome.js';
import type { ITeamAlerter } from '../ports/team-alerter.port.js';

/** How many messages are on their way at once: providers limit the connections of one sender. */
const maximumConcurrentMails = 5;

/** Tells the team by email (F50, design part 1 §3): one message for each person, so nobody sees who else gets it. */
export class EmailTeamAlerter implements ITeamAlerter {
  readonly channel = 'email';

  readonly part = StatusConfigPart.emailAlerts;

  private readonly addresses: readonly string[];

  /**
   * @param mailer - sends one message.
   * @param addresses - `teamAlerts.email` of `status.yml`; one that is there twice gets one message.
   */
  constructor(
    private readonly mailer: IStatusMailer,
    addresses: readonly string[],
  ) {
    this.addresses = [...new Set(addresses)];
  }

  /** {@inheritDoc ITeamAlerter.tell} */
  async tell(alert: ITeamAlert): Promise<ITeamAlertOutcome> {
    const outcomes: IStatusMailOutcome[] = [];
    for (let start = 0; start < this.addresses.length; start += maximumConcurrentMails) {
      const group = this.addresses.slice(start, start + maximumConcurrentMails);
      outcomes.push(...(await Promise.all(group.map((address) => this.send(address, alert)))));
    }
    const refusals = outcomes.filter(({ verdict }) => verdict !== StatusMailVerdict.accepted);
    const [firstRefusal] = refusals;
    if (firstRefusal === undefined) {
      return { isDelivered: true, reason: null };
    }
    const count = `${String(refusals.length)} of ${String(outcomes.length)} people were not told`;
    return {
      isDelivered: refusals.length < outcomes.length,
      reason: `${count}: ${firstRefusal.reason ?? 'not delivered'}`,
    };
  }

  /** Sends one person their message. */
  private send(address: string, { title, text, link }: ITeamAlert): Promise<IStatusMailOutcome> {
    return this.mailer.send({
      to: address,
      subject: `${teamAlertWords.source}: ${title.replace(/\s+/g, ' ')}`,
      text: `${[text, ...(link === null ? [] : [link])].join('\n\n')}\n`,
    });
  }
}
