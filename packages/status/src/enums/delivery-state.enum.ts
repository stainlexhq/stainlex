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
  /** It was four hours old, or was waiting in a database that was restored. The person was not told by this server. */
  dropped = 'dropped',
}
