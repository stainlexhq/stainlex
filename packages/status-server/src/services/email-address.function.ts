import { peopleTextLimits } from '../constants/people-text-limits.constant.js';

/** One name, one `@`, one host, and no space. Whether the mailbox exists only a mail would show. */
const emailPattern = /^[^\s@]+@[^\s@]+$/;

/**
 * Reads an email address that somebody typed.
 *
 * @param text - what they typed.
 * @returns the address in the one spelling the database has, without spaces around it and in lower case; `null` when it is
 *   none.
 */
export function toEmailAddress(text: string): string | null {
  const email = text.trim().toLowerCase();
  return email.length <= peopleTextLimits.email && emailPattern.test(email) ? email : null;
}
