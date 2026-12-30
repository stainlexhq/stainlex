/** What the mail provider said to one message (F50, design part 1 §3): what the sender does next follows from it. */
export enum StatusMailVerdict {
  /** The provider took the message. */
  accepted = 'accepted',
  /** Not this message now, for a reason that says nothing of the others, or that we do not know. It may be sent again. */
  tryLater = 'tryLater',
  /** No message now: the provider cannot be reached, refuses our login or our sender, or says that we send too much. */
  pause = 'pause',
  /** Nobody knows: the provider had the whole message, and then said nothing. Sent again, it could arrive twice. */
  uncertain = 'uncertain',
  /** Never to this address: it does not exist, or takes no mail. */
  never = 'never',
}
