import { describe, expect, it } from 'vitest';

import {
  reservedVersion4Ranges,
  reservedVersion6Ranges,
} from '../constants/reserved-address-ranges.constant.js';
import { isPublicAddress } from './public-address.function.js';

/** The ends of the blocks that matter most, written out, so that a block with a wrong length is seen. */
const reservedAddresses = [
  ...['0.0.0.0', '0.255.255.255', '10.0.0.0', '10.255.255.255', '100.64.0.0', '100.127.255.255'],
  ...['127.0.0.1', '127.255.255.255', '169.254.0.0', '169.254.169.254', '169.254.255.255'],
  ...['172.16.0.0', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.0.0'],
  ...['192.168.255.255', '198.18.0.0', '198.19.255.255', '198.51.100.1', '203.0.113.255'],
  ...['224.0.0.1', '239.255.255.255', '240.0.0.0', '255.255.255.255'],
  ...['::', '::1', '100::1', '2001::1', '2001:db8::1', '2002::1', '3fff::1', '5f00::1'],
  ...['fc00::1', 'fd00:ec2::254', 'fdff:ffff::1', 'fe80::1', 'febf::1', 'fec0::1', 'ff02::1'],
  ...['4000::1', '8000::1', 'e000::1'],
];

/** The neighbours of those blocks, and other addresses that anybody may call. */
const publicAddresses = [
  ...['1.0.0.0', '9.255.255.255', '11.0.0.0', '100.63.255.255', '100.128.0.0', '126.255.255.255'],
  ...['128.0.0.0', '169.253.255.255', '169.255.0.0', '172.15.255.255', '172.32.0.0'],
  ...['192.0.1.0', '192.167.255.255', '192.169.0.0', '198.17.255.255', '198.20.0.0'],
  ...['223.255.255.255', '2000::1', '2606:2800::1', '2001:200::1', '2a00::1', '3ffe::1'],
];

describe('isPublicAddress (F50, task 1852)', () => {
  it('refuses every reserved range in IPv4 and IPv6, also one inside the other', () => {
    const firstAddresses = [...reservedVersion4Ranges, ...reservedVersion6Ranges]
      .map(({ block }) => block.split('/')[0] ?? '')
      // An address of its own rule: see the next test.
      .filter((address) => address !== '64:ff9b::');
    const version4 = reservedAddresses.filter((address) => !address.includes(':'));
    const inside = version4.flatMap((address) => [
      `::ffff:${address}`,
      `::${address}`,
      `64:ff9b::${address}`,
      `64:ff9b:1::${address}`,
    ]);
    const inHexadecimal = ['::ffff:7f00:1', '0:0:0:0:0:ffff:a00:1', '64:ff9b::a9fe:a9fe'];
    // 6to4 and Teredo hold an address of version 4 too, here 10.0.0.1.
    const tunnels = ['2002:a00:1::1', '2001:0:a00:1::1'];

    const all = [...firstAddresses, ...reservedAddresses, ...inside, ...inHexadecimal, ...tunnels];

    expect(all.filter(isPublicAddress)).toEqual([]);
  });

  it('lets public addresses pass, also one of version 4 that a network without version 4 translates', () => {
    const translated = ['64:ff9b::1.0.0.0', '64:ff9b::c0a9:1'];

    const refused = [...publicAddresses, ...translated].filter((one) => !isPublicAddress(one));

    expect(refused).toEqual([]);
  });

  it('refuses what is not one plain address', () => {
    const odd = [
      '',
      'example.com',
      '1.2.3',
      '010.0.0.1',
      '1.0.0.1/8',
      '2606:2800::1%eth0',
      '[::1]',
    ];

    expect(odd.filter(isPublicAddress)).toEqual([]);
  });
});
