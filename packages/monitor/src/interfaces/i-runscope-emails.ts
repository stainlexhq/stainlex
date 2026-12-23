import type { IRunscopeEmailRecipient } from './i-runscope-email-recipient.js';

/**
 * An environment's `emails` object (raw 10 section 1.2: `emails{notify_on, notify_threshold, notify_all}`). The value
 * set of `notify_on` is UNCONFIRMED.
 */
export interface IRunscopeEmails {
  /** When to email, for example `failures`. */
  notify_on?: string;
  /** The consecutive-failure threshold. */
  notify_threshold?: number;
  /** Whether every test run emails. */
  notify_all?: boolean;
  /** The addresses to email. The key is UNCONFIRMED (G7). */
  recipients?: IRunscopeEmailRecipient[];
}
