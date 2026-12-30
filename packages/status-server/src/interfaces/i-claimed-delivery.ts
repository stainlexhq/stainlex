import type { IDelivery } from '@stainlex/status';

/** One message that this sender alone may send (F50, design part 2 §10.2). */
export interface IClaimedDelivery extends Pick<IDelivery, 'noticeId' | 'subscriberId'> {
  /** Until when. It also tells this claim from every other one of the same message. */
  leaseUntil: number;
}
