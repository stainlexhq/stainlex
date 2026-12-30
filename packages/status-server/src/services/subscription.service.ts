import {
  type IStatusStore,
  type ISubscriberConsent,
  labelComponents,
  pageWords,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { ISubscription } from '../interfaces/i-subscription.js';

/** A subscriber with the name of the page. */
interface ISubscriptionRow {
  id: string;
  state: SubscriberState;
  isWholePage: 0 | 1;
  createdAt: number;
  pageName: string;
}

/** A group of components. */
interface IGroupRow {
  id: string;
  name: string;
}

/** A component, and whether the person chose it. */
interface IChosenComponentRow extends IGroupRow {
  groupId: string | null;
  isChosen: 0 | 1;
}

/** Finds the subscription that a link in an email leads to, and confirms it (F50, design part 2 §10.1). */
export class SubscriptionService {
  /**
   * @param store - the store of the open status database.
   * @param clock - the only source of now.
   * @param publicUrl - the page with the form, for the proof.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
    private readonly publicUrl: string,
  ) {}

  /**
   * Finds a subscription. It changes nothing, because programs that only look at links ask too.
   *
   * @param linkToken - the token of the link.
   * @returns the subscription; `null` when there is none, or nothing that it was for is on the page any more.
   */
  async find(linkToken: string): Promise<ISubscription | null> {
    const [row] = await this.store.reader.readAll<ISubscriptionRow>({
      sql: `SELECT subscriber.id, state, isWholePage, createdAt, page.name AS pageName
        FROM subscriber JOIN page ON page.id = pageId WHERE linkToken = ?1`,
      values: [linkToken],
    });
    if (row === undefined) return null;
    const componentNames = row.isWholePage === 1 ? null : await this.listChosen(row.id);
    if (componentNames?.length === 0) return null;
    return {
      isActive: row.state === SubscriberState.active,
      createdAt: row.createdAt,
      consentText: pageWords.signUp.consent(row.pageName, componentNames),
    };
  }

  /**
   * Confirms a subscription, with the proof of when, to what and where the person agreed. Only here does an address that left
   * before come back: whoever merely types it must not be able to do that.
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
      source: subscriberWords.confirmedSource(this.publicUrl),
    };
    const [confirmedCount] = await this.store.outsideWrites.write([
      {
        sql: `UPDATE subscriber
          SET state = '${SubscriberState.active}', confirmedAt = ?1, consentJson = ?2, quarantinedAt = NULL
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

  /** @returns the names of the components a person chose that are still on the page, in its order. */
  private async listChosen(subscriberId: string): Promise<string[]> {
    const { reader } = this.store;
    const [components, groups] = await Promise.all([
      reader.readAll<IChosenComponentRow>({
        sql: `SELECT id, name, groupId, EXISTS (SELECT 1 FROM subscriberComponent
            WHERE subscriberId = ?1 AND componentId = component.id) AS isChosen
          FROM component WHERE archivedAt IS NULL ORDER BY position, id`,
        values: [subscriberId],
      }),
      reader.readAll<IGroupRow>({ sql: 'SELECT id, name FROM componentGroup', values: [] }),
    ]);
    const labels = labelComponents(components, groups);
    return components
      .filter(({ isChosen }) => isChosen === 1)
      .map(({ id, name }) => labels.get(id) ?? name);
  }
}
