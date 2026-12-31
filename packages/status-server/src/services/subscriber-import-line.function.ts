import {
  ChangeTargetKind,
  createStatusId,
  type IChange,
  type IChangeActor,
} from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import { subscriberActions } from '../constants/subscriber-actions.constant.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type { SubscriberArrivalCounts } from '../interfaces/i-arriving-subscriber.js';

/** @returns how many people of a list are written, whoever is only refreshed too. */
export function countArriving(counts: SubscriberArrivalCounts): number {
  const { added, asked, held, refreshed, setAside } = SubscriberArrival;
  return [added, asked, held, refreshed, setAside]
    .map((arrival) => counts[arrival])
    .reduce((sum, count) => sum + count, 0);
}

/**
 * Makes the line of the change log for an import: who, when and how many, and nobody's address.
 *
 * @param random - for the id of the line.
 * @param pageId - the page.
 * @param actor - who imports.
 * @param counts - how many people of the list become what.
 * @returns the change.
 */
export function toSubscriberImportLine(
  random: IRandom,
  pageId: string,
  actor: IChangeActor,
  counts: SubscriberArrivalCounts,
): IChange {
  return {
    ...{ id: createStatusId(random), pageId, actor, action: subscriberActions.import },
    target: { kind: ChangeTargetKind.subscriber, id: pageId },
    writtenTexts: [
      { name: 'count', text: String(countArriving(counts)) },
      { name: 'askedCount', text: String(counts[SubscriberArrival.asked]) },
    ],
  };
}
