/**
 * Somebody in the list `/v2/:page_id/subscribers` of Instatus, as its reference has it (raw 19 §9).
 *
 * @remarks
 * A real row had all of these, for somebody who is told by email (raw 23 §3). `readInstatusSubscriber` is the one place that knows this shape.
 */
export interface IInstatusSubscriber {
  id: string;
  /** These three are empty, or left out, for a way in which the person is not told. */
  email: string | null;
  phone: string | null;
  webhook: string | null;
  /** Whether they are told. It does not say that they agreed: a team can add people without asking them. */
  confirmed: boolean;
  /** Whether Instatus lets the page write to them. */
  approved: boolean;
  /** Whether they hear of the whole page. */
  all: boolean;
  /** Since when they are in the list, as ISO 8601 writes it; `null` when it does not say. It is not when they agreed. */
  listedAt: string | null;
  /** The ids of what they chose. */
  componentIds: readonly string[];
}
