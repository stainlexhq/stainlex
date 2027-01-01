/** Why a sign-up did not arrive: the values of `data-status-sign-up-failure`, whose words the page has. */
export type SignUpFailure = 'refused' | 'tooMany' | 'unreachable';

/**
 * Judges the answer to a sign-up for emails.
 *
 * @param status - the HTTP status; `null` when no answer came, or none that this page may read.
 * @returns why it did not arrive; `null` when it did. A status nobody expects, such as a proxy's 502, is a server that is down.
 */
export function judgeSignUp(status: number | null): SignUpFailure | null {
  if (status === null) return 'unreachable';
  if (status >= 200 && status < 300) return null;
  if (status === 400) return 'refused';
  return status === 429 ? 'tooMany' : 'unreachable';
}
