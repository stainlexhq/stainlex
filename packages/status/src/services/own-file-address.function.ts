/** Stands for the page's host, which the team's text does not know. No page has this one. */
const pageHost = 'page.invalid';

/** From where the addresses are read: an address without a host is one of the page's own. */
export const pageBaseAddress = `https://${pageHost}/`;

/**
 * Tells whether the page may load a file: its policy allows its own host and `data:`, which holds the file itself.
 *
 * @param address - the address as it stands in the team's text.
 * @returns whether it leads to no other host. An address of the page's own that names the host is another one here, since a
 *   page can move.
 */
export function isOwnFileAddress(address: string): boolean {
  if (!URL.canParse(address, pageBaseAddress)) return false;
  const { host, protocol } = new URL(address, pageBaseAddress);
  return protocol === 'data:' || (protocol === 'https:' && host === pageHost);
}
