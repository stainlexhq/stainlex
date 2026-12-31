import {
  type IStatusStore,
  type ISubscriberConsent,
  pageWords,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { ISubscription } from '../interfaces/i-subscription.js';
import type { SubscriberChoiceService } from './subscriber-choice.service.js';

/** A subscriber with the name of the page. */
interface ISubscriptionRow {
  id: string;
  state: SubscriberState;
  isWholePage: 0 | 1;
  createdAt: number;
  consentJson: string;
  pageName: string;
}

/** Finds the subscription that a link in an email leads to, and confirms it (F50, design part 2 §10.1). */
export class SubscriptionService {
  /**
   * @param store - the store of the open status database.
   * @param clock - the only source of now.
   * @param publicUrl - the page with the form, for the proof.
   * @param choices - knows what the person chose.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
    private readonly publicUrl: string,
    private readonly choices: SubscriberChoiceService,
  ) {}

  /**
   * Finds a subscription. It changes nothing, because programs that only look at links ask too.
   *
   * @param linkToken - the token of the link.
   * @returns the subscription; `null` when there is none, or when nobody confirmed it and nothing that it was for is on the page
   *   any more.
   */
  async find(linkToken: string): Promise<ISubscription | null> {
    const [row] = await this.store.reader.readAll<ISubscriptionRow>({
      sql: `SELECT subscriber.id, state, isWholePage, createdAt, consentJson, page.name AS pageName
        FROM subscriber JOIN page ON page.id = pageId WHERE linkToken = ?1`,
      values: [linkToken],
    });
    if (row === undefined) return null;
    const componentNames = row.isWholePage === 1 ? null : await this.listChosen(row.id);
    const isChoiceGone = componentNames?.length === 0;
    if (isChoiceGone && row.state === SubscriberState.unconfirmed) return null;
    return {
      isActive: row.state === SubscriberState.active,
      isChoiceGone,
      createdAt: row.createdAt,
      askedSource: this.findSource(row),
      consentText: pageWords.signUp.consent(row.pageName, componentNames),
    };
  }

  /**
   * Confirms a subscription, with the proof of when, to what and where the person agreed. Only here does an address that left
   * before come back: whoever merely types it must not be able to do that. The time is after that of their leaving, whatever the
   * clock says, so that a restore does not take them for gone.
   *
   * @param linkToken - the token of the link.
   * @param subscription - the subscription with the words that were shown.
   * @returns whether it was confirmed; not when somebody asked again since, or it was confirmed or deleted meanwhile.
   */
  async confirm(linkToken: string, subscription: ISubscription): Promise<boolean> {
    const nowMs = this.clock.now().getTime();
    const consent: ISubscriberConsent = {
      at: nowMs,
      text: subscription.consentText,
      source: subscriberWords.confirmedSource(subscription.askedSource),
      isOwn: true,
    };
    const [confirmedCount] = await this.store.outsideWrites.write([
      {
        sql: `UPDATE subscriber
          SET state = '${SubscriberState.active}', consentJson = ?2, quarantinedAt = NULL,
            confirmedAt = max(?1, COALESCE((SELECT at + 1 FROM suppression WHERE addressHash = subscriber.addressHash), 0))
          WHERE linkToken = ?3 AND createdAt = ?4 AND state <> '${SubscriberState.active}'`,
        values: [nowMs, JSON.stringify(consent), linkToken, subscription.createdAt],
      },
      {
        sql: `DELETE FROM suppression WHERE addressHash = (SELECT addressHash FROM subscriber
          WHERE linkToken = ?1 AND state = '${SubscriberState.active}')`,
        values: [linkToken],
      },
    ]);
    return confirmedCount === 1;
  }

  /** @returns where they were asked for. Whoever confirmed before and comes back does so by the form, and has the old proof still. */
  private findSource({ consentJson, state }: ISubscriptionRow): string {
    return state === SubscriberState.unconfirmed
      ? (JSON.parse(consentJson) as ISubscriberConsent).source
      : subscriberWords.formSource(this.publicUrl);
  }

  /** @returns the names of the components a person chose that are still on the page, in its order. */
  private async listChosen(subscriberId: string): Promise<string[]> {
    const choices = await this.choices.listChoices(subscriberId);
    return choices.filter(({ isChosen }) => isChosen).map(({ label }) => label);
  }
}
