/** The longest last-but-one label of a public suffix with two labels, such as `co.uk` and `com.au`. */
const longestSuffixLabel = 3;

/**
 * Names the provider of a name server by the name it is known by (F50, design part 1 §1).
 *
 * @param nameServer - the host name of the server.
 * @returns the label before the public suffix without a number at its end: `awsdns` for `ns-12.awsdns-34.co.uk`, and
 *   `cloudflare` for `ada.ns.cloudflare.com`. Many providers spread their servers over several domains, so whole names would
 *   not match.
 */
export function toDnsProvider(nameServer: string): string {
  const labels = nameServer.toLowerCase().replace(/\.$/, '').split('.');
  const hasLongSuffix = labels.length > 2 && (labels.at(-2) ?? '').length <= longestSuffixLabel;
  const label = labels.at(hasLongSuffix ? -3 : -2) ?? labels[0] ?? '';
  return label.replace(/-?\d+$/, '');
}

/**
 * Names the network of an IP address.
 *
 * @param address - the address.
 * @returns its first three bytes for version 4, and its first three groups for version 6: the smallest blocks that are
 *   routed by themselves.
 */
export function toNetwork(address: string): string {
  if (address.includes('.')) {
    return address.split('.').slice(0, 3).join('.');
  }
  const [start = '', end] = address.toLowerCase().split('::');
  const head = start === '' ? [] : start.split(':');
  const tail = end === undefined || end === '' ? [] : end.split(':');
  const zeros = end === undefined ? 0 : 8 - head.length - tail.length;
  const groups = [...head, ...Array.from({ length: zeros }, () => '0'), ...tail];
  return groups
    .slice(0, 3)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
