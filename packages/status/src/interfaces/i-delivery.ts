import type { DeliveryState } from '../enums/delivery-state.enum.js';

/** One person who is told of one notice (F50, design part 2 §10.2, appendix §A, table `delivery`). */
export interface IDelivery {
  /** The notice. */
  noticeId: string;
  /** The person. */
  subscriberId: string;
  /** What became of it. */
  state: DeliveryState;
  /** How often it was tried. */
  attempts: number;
  /** When it is to be tried next, in milliseconds since 1970. */
  dueAt: number;
  /** Until when a sender has it; `null` while none has. */
  leaseUntil: number | null;
  /** What the provider said last, or why it was dropped, without any address; `null` for neither. */
  reason: string | null;
  /** The notice of the newer update that this person gets in its place; `null` for none, and once that one is taken back. */
  newerNoticeId: string | null;
}
