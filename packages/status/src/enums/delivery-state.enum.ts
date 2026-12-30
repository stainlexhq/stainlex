/** What became of telling one person of one notice (F50, appendix 2 §I): the values of the `state` column of `delivery`. */
export enum DeliveryState {
  /** To be sent when it is due. */
  waiting = 'waiting',
  /** A sender has it, until its lease ends. */
  sending = 'sending',
  /** The provider took it. */
  sent = 'sent',
  /** The provider refused it for good. */
  refused = 'refused',
  /** A newer update of the same incident went in its place. */
  replaced = 'replaced',
  /**
   * Nobody waits for it any more: the incident ended first, or the person left, confirmed or was put aside first. Or it was waiting
   * in a database that was restored, and the lost server has probably sent it.
   */
  dropped = 'dropped',
  /** Lost: it could not be sent within four hours. The person was not told. */
  expired = 'expired',
  /** The provider had the whole message and never said whether it took it. It may have arrived, so it does not go twice. */
  uncertain = 'uncertain',
}
