/**
 * One entry of an environment's `emails.recipients`. The key and its entry's keys are UNCONFIRMED (G7: no real
 * export has been read); only `email` is used.
 */
export interface IRunscopeEmailRecipient {
  /** The recipient's id. UNCONFIRMED. */
  id?: string;
  /** The recipient's display name. UNCONFIRMED. */
  name?: string;
  /** The recipient's address. UNCONFIRMED. */
  email?: string;
}
