import type { IReservedAddressRange } from '../interfaces/i-reserved-address-range.js';

/**
 * The IP addresses that an address a person typed may not lead to (F50, design of the hub §H4.2, task 1852).
 *
 * Copied row by row from the registries of IANA, all read on 2026-12-30. Each table says which, and when that registry was
 * last updated, so that a later copy can be compared with it.
 *
 * @remarks
 * Blocks that the special-purpose registries call globally reachable are in it too, such as those of AS112: they serve
 * the network itself, and no website is there.
 */

/**
 * IANA IPv4 Special-Purpose Address Registry, last updated 2026-12-08, every row.
 * https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml
 */
const specialVersion4: readonly IReservedAddressRange[] = [
  { block: '0.0.0.0/8', name: 'This network' },
  { block: '0.0.0.0/32', name: 'This host on this network' },
  { block: '10.0.0.0/8', name: 'Private-Use' },
  { block: '100.64.0.0/10', name: 'Shared Address Space' },
  { block: '127.0.0.0/8', name: 'Loopback' },
  { block: '169.254.0.0/16', name: 'Link Local' },
  { block: '172.16.0.0/12', name: 'Private-Use' },
  { block: '192.0.0.0/24', name: 'IETF Protocol Assignments' },
  { block: '192.0.0.0/29', name: 'IPv4 Service Continuity Prefix' },
  { block: '192.0.0.8/32', name: 'IPv4 dummy address' },
  { block: '192.0.0.9/32', name: 'Port Control Protocol Anycast' },
  { block: '192.0.0.10/32', name: 'Traversal Using Relays around NAT Anycast' },
  { block: '192.0.0.170/32', name: 'NAT64/DNS64 Discovery' },
  { block: '192.0.0.171/32', name: 'NAT64/DNS64 Discovery' },
  { block: '192.0.2.0/24', name: 'Documentation (TEST-NET-1)' },
  { block: '192.31.196.0/24', name: 'AS112-v4' },
  { block: '192.52.193.0/24', name: 'AMT' },
  { block: '192.88.99.0/24', name: 'Deprecated (6to4 Relay Anycast)' },
  { block: '192.88.99.2/32', name: '6a44-relay anycast address' },
  { block: '192.168.0.0/16', name: 'Private-Use' },
  { block: '192.175.48.0/24', name: 'Direct Delegation AS112 Service' },
  { block: '198.18.0.0/15', name: 'Benchmarking' },
  { block: '198.51.100.0/24', name: 'Documentation (TEST-NET-2)' },
  { block: '203.0.113.0/24', name: 'Documentation (TEST-NET-3)' },
  { block: '240.0.0.0/4', name: 'Reserved' },
  { block: '255.255.255.255/32', name: 'Limited Broadcast' },
];

/**
 * IANA IPv4 Address Space Registry, last updated 2025-10-10: its rows 224/8 to 239/8, which the special-purpose registry
 * leaves out, as one block.
 * https://www.iana.org/assignments/ipv4-address-space/ipv4-address-space.xhtml
 */
const multicastVersion4: readonly IReservedAddressRange[] = [
  { block: '224.0.0.0/4', name: 'Multicast' },
];

/**
 * IANA IPv6 Special-Purpose Address Registry, last updated 2025-10-09, every row.
 * https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml
 */
const specialVersion6: readonly IReservedAddressRange[] = [
  { block: '::1/128', name: 'Loopback Address' },
  { block: '::/128', name: 'Unspecified Address' },
  { block: '::ffff:0:0/96', name: 'IPv4-mapped Address' },
  { block: '64:ff9b::/96', name: 'IPv4-IPv6 Translat.' },
  { block: '64:ff9b:1::/48', name: 'IPv4-IPv6 Translat.' },
  { block: '100::/64', name: 'Discard-Only Address Block' },
  { block: '100:0:0:1::/64', name: 'Dummy IPv6 Prefix' },
  { block: '2001::/23', name: 'IETF Protocol Assignments' },
  { block: '2001::/32', name: 'TEREDO' },
  { block: '2001:1::1/128', name: 'Port Control Protocol Anycast' },
  { block: '2001:1::2/128', name: 'Traversal Using Relays around NAT Anycast' },
  { block: '2001:1::3/128', name: 'DNS-SD Service Registration Protocol Anycast' },
  { block: '2001:2::/48', name: 'Benchmarking' },
  { block: '2001:3::/32', name: 'AMT' },
  { block: '2001:4:112::/48', name: 'AS112-v6' },
  { block: '2001:10::/28', name: 'Deprecated (previously ORCHID)' },
  { block: '2001:20::/28', name: 'ORCHIDv2' },
  { block: '2001:30::/28', name: 'Drone Remote ID Protocol Entity Tags (DETs) Prefix' },
  { block: '2001:db8::/32', name: 'Documentation' },
  { block: '2002::/16', name: '6to4' },
  { block: '2620:4f:8000::/48', name: 'Direct Delegation AS112 Service' },
  { block: '3fff::/20', name: 'Documentation' },
  { block: '5f00::/16', name: 'Segment Routing (SRv6) SIDs' },
  { block: 'fc00::/7', name: 'Unique-Local' },
  { block: 'fe80::/10', name: 'Link-Local Unicast' },
];

/**
 * IANA Internet Protocol Version 6 Address Space, last updated 2025-10-23: every row but `2000::/3`, "Global Unicast", the
 * only block from which addresses are given out.
 * https://www.iana.org/assignments/ipv6-address-space/ipv6-address-space.xhtml
 */
const notGlobalUnicastVersion6: readonly IReservedAddressRange[] = [
  { block: '::/8', name: 'Reserved by IETF' },
  { block: '100::/8', name: 'Reserved by IETF' },
  { block: '200::/7', name: 'Reserved by IETF' },
  { block: '400::/6', name: 'Reserved by IETF' },
  { block: '800::/5', name: 'Reserved by IETF' },
  { block: '1000::/4', name: 'Reserved by IETF' },
  { block: '4000::/3', name: 'Reserved by IETF' },
  { block: '6000::/3', name: 'Reserved by IETF' },
  { block: '8000::/3', name: 'Reserved by IETF' },
  { block: 'a000::/3', name: 'Reserved by IETF' },
  { block: 'c000::/3', name: 'Reserved by IETF' },
  { block: 'e000::/4', name: 'Reserved by IETF' },
  { block: 'f000::/5', name: 'Reserved by IETF' },
  { block: 'f800::/6', name: 'Reserved by IETF' },
  { block: 'fc00::/7', name: 'Unique Local Unicast' },
  { block: 'fe00::/9', name: 'Reserved by IETF' },
  { block: 'fe80::/10', name: 'Link-Scoped Unicast' },
  { block: 'fec0::/10', name: 'Reserved by IETF' },
  { block: 'ff00::/8', name: 'Multicast' },
];

/** Every refused block of version 4. */
export const reservedVersion4Ranges = [...specialVersion4, ...multicastVersion4];

/** Every refused block of version 6. */
export const reservedVersion6Ranges = [...specialVersion6, ...notGlobalUnicastVersion6];

/**
 * The first 96 bits of a version 6 address that stands for the version 4 address in its last 32 (RFC 6052). It is in the
 * table above as `64:ff9b::/96`. In a network without version 4 the DNS gives such an address for every host that has
 * only version 4, so it is as public as the address inside it.
 */
export const translatedVersion4Prefix = '64:ff9b::';
