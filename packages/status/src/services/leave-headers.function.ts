import type { ILeaveHeaders } from '../interfaces/i-leave-headers.js';

/**
 * Builds the two headers of RFC 8058 that every email to a subscriber has (F50, design part 2 §10.1): by them a mail program
 * leaves with one POST of its own, without a page.
 *
 * @param subscriberUrl - `subscriberUrl` of `status.yml`.
 * @param linkToken - the token of the person the mail goes to.
 * @returns the headers.
 */
export function toLeaveHeaders(subscriberUrl: string, linkToken: string): ILeaveHeaders {
  return {
    'List-Unsubscribe': `<${new URL(`/leave/${linkToken}`, subscriberUrl).href}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}
