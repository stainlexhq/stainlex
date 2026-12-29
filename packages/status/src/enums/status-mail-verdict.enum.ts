/** What the mail provider said to one message (F50, design part 1 §3): what the sender does next follows from it. */
export enum StatusMailVerdict {
  /** The provider took the message. */
  accepted = 'accepted',
  /** Not now: a temporary refusal, a limit, or no answer. The same message may be sent again. */
  tryLater = 'tryLater',
  /** Never: sending the same message again cannot help. */
  never = 'never',
}
