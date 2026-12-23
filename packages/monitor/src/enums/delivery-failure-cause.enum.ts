/**
 * Why a delivery failed, when the cause is known beyond its reason (F48 M17, design §5.8, ruling R48): a channel
 * sets it only where it finds the fact, and the run raises its diagnostic from it, never from a count.
 */
export enum DeliveryFailureCause {
  /** The channel's `{{env.NAME}}` secret names a variable that is not set, so nothing was sent. */
  secretMissing = 'secretMissing',
}
