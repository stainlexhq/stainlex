/**
 * Makes the address of a page from its host.
 *
 * @param typed - the host as somebody has typed it at a service.
 * @returns the address; `null` when it is none.
 */
export function toHostAddress(typed: string): string | null {
  const host = typed
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '');
  return /^[a-z\d](?:[a-z\d-]*\.)+[a-z\d-]+$/i.test(host) ? `https://${host}` : null;
}
