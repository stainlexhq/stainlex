/** Why no email to subscribers goes out, and how it goes on (F50, design part 2 §10.2). */
export interface IMailQueuePause {
  /** Since when the provider takes nothing, in milliseconds since 1970. */
  since: number;
  /** When the queue tries again. */
  untilAt: number;
  /** The provider's words, without any address. */
  reason: string;
}

/** How the emails to subscribers stand: counts, and nobody's address. */
export interface IMailQueue {
  /** Whether mail goes out: once a test email has passed; `null` while `status.yml` lets nobody sign up for emails. */
  isOn: boolean | null;
  /** How many wait to be sent. */
  waitingCount: number;
  /** How many a sender has now. */
  sendingCount: number;
  /** Why the queue waits; `null` while it does not. */
  pause: IMailQueuePause | null;
}
