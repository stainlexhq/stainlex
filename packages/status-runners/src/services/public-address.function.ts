import { BlockList, isIP } from 'node:net';

import {
  reservedVersion4Ranges,
  reservedVersion6Ranges,
  translatedVersion4Prefix,
} from '../constants/reserved-address-ranges.constant.js';
import type { IReservedAddressRange } from '../interfaces/i-reserved-address-range.js';

/** How many bits of a translated address stand before the version 4 address in it. */
const translatedPrefixLength = 96;

/** @returns the first address of a block, and the length of its prefix. */
function splitBlock({ block }: IReservedAddressRange): [string, number] {
  const [address = '', length = ''] = block.split('/');
  return [address, Number(length)];
}

/**
 * One list for each version: in a list of both, the row `::ffff:0:0/96` of version 6 would hold every address of version 4.
 */
const reservedVersion4 = new BlockList();
const reservedVersion6 = new BlockList();
const translated = new BlockList();
const translatedReserved = new BlockList();

for (const range of reservedVersion4Ranges) {
  const [address, length] = splitBlock(range);
  reservedVersion4.addSubnet(address, length, 'ipv4');
  translatedReserved.addSubnet(
    `${translatedVersion4Prefix}${address}`,
    translatedPrefixLength + length,
    'ipv6',
  );
}
for (const range of reservedVersion6Ranges) {
  reservedVersion6.addSubnet(...splitBlock(range), 'ipv6');
}
translated.addSubnet(translatedVersion4Prefix, translatedPrefixLength, 'ipv6');

/**
 * Says whether an IP address is one on the public internet (F50, design of the hub §H4.2).
 *
 * @param address - the address, of version 4 or 6, as the DNS gives it.
 * @returns `false` for every private or reserved address, also when it is written inside one of version 6, and for
 *   anything that is not one plain address.
 */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  // A zone, as in `fe80::1%eth0`, names a network card of this machine.
  if (version === 0 || address.includes('%')) {
    return false;
  }
  if (version === 4) {
    return !reservedVersion4.check(address, 'ipv4');
  }
  return translated.check(address, 'ipv6')
    ? !translatedReserved.check(address, 'ipv6')
    : !reservedVersion6.check(address, 'ipv6');
}
