import type { ISitePage } from '../interfaces/i-site-page.js';
import { removeTrailingSlashes } from './trailing-slashes.function.js';

/** What a link of the team's own may open; anything else, such as `javascript:`, could run in the page. */
const safeSchemes: readonly string[] = ['https:', 'http:', 'mailto:'];

/**
 * Makes the address of one of the page's own files, from the root of its host, so that it is right on every page and on
 * whatever host shows the page.
 *
 * @param page - the page, which may live under a path, such as `https://example.com/status`.
 * @param key - the file's key, such as `history`; empty for the front page.
 * @returns the address.
 */
export function toPageAddress({ url }: ISitePage, key: string): string {
  const path = URL.canParse(url) ? removeTrailingSlashes(new URL(url).pathname) : '';
  return `${path}/${key}`;
}

/**
 * Makes the address of an event's own page.
 *
 * @param page - the page.
 * @param eventId - the event's id.
 * @returns the address, which never changes.
 */
export function toEventAddress(page: ISitePage, eventId: string): string {
  return toPageAddress(page, `incidents/${encodeURIComponent(eventId)}`);
}

/**
 * Tells whether an address the team typed may be a link.
 *
 * @param url - the address.
 * @returns whether it is a whole address with a scheme that opens a page or an email.
 */
export function isSafeLink(url: string): boolean {
  return URL.canParse(url) && safeSchemes.includes(new URL(url).protocol);
}
