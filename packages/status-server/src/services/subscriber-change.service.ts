import {
  ChangeTargetKind,
  type IChange,
  type IContentRequest,
  type IStatusStore,
  SubscriberState,
  SuppressionReason,
  type SuppressionService,
} from '@stainlex/status';

import { subscriberActions } from '../constants/subscriber-actions.constant.js';

/**
 * Makes the team's changes to subscribers, each with its row in the change log (F50, design part 1 §4.2 and part 3 §17).
 *
 * @remarks
 * The log has the id of the subscriber and never the address: it is kept for 400 days, and nobody who was deleted may be in it.
 */
export class SubscriberChangeService {
  /**
   * @param store - where the subscribers are.
   * @param suppression - deletes them, and keeps the hash.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly suppression: SuppressionService,
  ) {}

  /**
   * Deletes a subscriber with all that is about them. Only the keyed hash of the address stays.
   *
   * @param request - who deletes them.
   * @param id - the subscriber, who exists.
   */
  async delete({ change }: Pick<IContentRequest, 'change'>, id: string): Promise<void> {
    await this.suppression.deleteLogged(
      toLoggedChange(change, subscriberActions.delete, id),
      { sql: 'SELECT id FROM subscriber WHERE id = ?1', values: [id] },
      SuppressionReason.deleted,
    );
  }

  /**
   * Changes what somebody hears of. What they agreed to stays as they said it.
   *
   * @param request - who changes it.
   * @param id - the subscriber, who exists.
   * @param componentIds - components of the page, one at least; `null` for everything on it.
   */
  async changeScope(
    { change }: Pick<IContentRequest, 'change'>,
    id: string,
    componentIds: readonly string[] | null,
  ): Promise<void> {
    await this.store.outsideWrites.writeLogged(
      {
        ...toLoggedChange(change, subscriberActions.changeScope, id),
        writtenTexts: [{ name: 'componentIds', text: (componentIds ?? []).join(' ') }],
      },
      [
        {
          sql: 'UPDATE subscriber SET isWholePage = ?2 WHERE id = ?1',
          values: [id, componentIds === null ? 1 : 0],
        },
        { sql: 'DELETE FROM subscriberComponent WHERE subscriberId = ?1', values: [id] },
        {
          sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
            SELECT subscriber.id, value FROM subscriber, json_each(?2) WHERE subscriber.id = ?1`,
          values: [id, JSON.stringify(componentIds ?? [])],
        },
      ],
    );
  }

  /**
   * Has status updates sent again to an address that refused one. It makes nobody active who is not put aside.
   *
   * @param request - who does it.
   * @param id - the subscriber, whose address is put aside.
   */
  async putBack({ change }: Pick<IContentRequest, 'change'>, id: string): Promise<void> {
    await this.store.outsideWrites.writeLogged(
      toLoggedChange(change, subscriberActions.putBack, id),
      [
        {
          sql: `UPDATE subscriber SET state = '${SubscriberState.active}', quarantinedAt = NULL
            WHERE id = ?1 AND state = '${SubscriberState.quarantined}'`,
          values: [id],
        },
      ],
    );
  }
}

/** @returns the change as the log keeps it. */
function toLoggedChange(change: IContentRequest['change'], action: string, id: string): IChange {
  return {
    ...change,
    action,
    target: { kind: ChangeTargetKind.subscriber, id },
    writtenTexts: [],
  };
}
