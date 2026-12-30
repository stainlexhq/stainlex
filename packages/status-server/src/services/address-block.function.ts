/** How many of the eight groups of an IPv6 address name the network: a customer gets a whole `/64` or more. */
const networkGroups = 4;

/** @returns the groups of one side of `::`. */
function splitGroups(side: string): string[] {
  return side === '' ? [] : side.split(':');
}

/**
 * Finds what a limit for an IP address counts as one.
 *
 * @param clientAddress - the address, as `resolveClientAddress` gives it.
 * @returns an IPv4 address as it is; for an IPv6 address its network, such as `2001:db8:0:1::/64`, because one computer can
 *   take any of the 2^64 addresses in it, a new one for each request.
 */
export function toAddressBlock(clientAddress: string): string {
  if (!clientAddress.includes(':')) {
    return clientAddress;
  }
  const [head = '', tail = ''] = clientAddress.split('::');
  const headGroups = splitGroups(head);
  const tailGroups = splitGroups(tail);
  const leftOut = Math.max(0, 8 - headGroups.length - tailGroups.length);
  const groups = [...headGroups, ...Array<string>(leftOut).fill('0'), ...tailGroups];
  const network = groups.slice(0, networkGroups).map((group) => group.replace(/^0+(?=.)/, ''));
  return `${network.join(':')}::/64`;
}
