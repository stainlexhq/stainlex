import type { DeliveryState, IDelivery } from '@stainlex/status';

/** One message that a sender may claim, as it was read (F50, design part 2 §10.2). */
export interface IDueDelivery extends Pick<IDelivery, 'noticeId' | 'subscriberId' | 'leaseUntil'> {
  /** `waiting`, or `sending` when the sender that had it is gone. */
  state: DeliveryState;
  /** Whether it is no news any more, or not for this person any more. */
  isOutdated: 0 | 1;
  /** Whether the person gets a newer update, and `DeliverySweepService` has not set this one aside yet. */
  isOvertaken: 0 | 1;
}
