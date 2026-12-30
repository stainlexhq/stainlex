import type { DeliveryState, IDelivery } from '@stainlex/status';

/** One message that a sender may claim, as it was read (F50, design part 2 §10.2). */
export interface IDueDelivery extends Pick<IDelivery, 'noticeId' | 'subscriberId' | 'leaseUntil'> {
  /** `waiting`, or `sending` when the sender that had it is gone. */
  state: DeliveryState;
  /** What becomes of it instead of being sent; `null` when it is to be sent. */
  ending: DeliveryState.replaced | DeliveryState.dropped | null;
}
