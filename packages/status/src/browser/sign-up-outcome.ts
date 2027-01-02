/** Why a sign-up did not arrive: the values of `data-status-sign-up-failure`, whose words the page has. */
export type SignUpFailure = 'refused' | 'tooMany' | 'tooManyToday' | 'unreachable';

/** The longest wait, in seconds, for which the page says to try again in an hour. */
const longestShortWait = 3_600;

/**
 * Judges the answer to a sign-up for emails.
 *
 * @param status - the HTTP status; `null` when no answer came, or none that this page may read.
 * @param retryAfter - the header `Retry-After`, in seconds; `null` when there is none that this page may read.
 * @returns why it did not arrive; `null` when it did. A status nobody expects, such as a proxy's 502, is a server that is down.
 */
export function judgeSignUp(
  status: number | null,
  retryAfter: string | null,
): SignUpFailure | null {
  if (status === null) return 'unreachable';
  if (status >= 200 && status < 300) return null;
  if (status === 400) return 'refused';
  if (status !== 429) return 'unreachable';
  return Number(retryAfter) > longestShortWait ? 'tooManyToday' : 'tooMany';
}
