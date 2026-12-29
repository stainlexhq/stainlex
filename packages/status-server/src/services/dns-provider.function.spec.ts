import { describe, expect, it } from 'vitest';

import { toDnsProvider, toNetwork } from './dns-provider.function.js';

describe('toDnsProvider (F50, task 1774)', () => {
  it.each([
    ['ns-12.awsdns-34.co.uk', 'awsdns'],
    ['ns-1536.awsdns-00.co.uk.', 'awsdns'],
    ['ns-99.awsdns-12.com', 'awsdns'],
    ['Ada.NS.Cloudflare.com', 'cloudflare'],
    ['ns1-03.azure-dns.com', 'azure-dns'],
    ['ns-cloud-a1.googledomains.com', 'googledomains'],
    ['dns1.p01.nsone.net', 'nsone'],
  ])('names the provider of %s', (server, provider) => {
    expect(toDnsProvider(server)).toBe(provider);
  });
});

describe('toNetwork (F50, task 1774)', () => {
  it.each([
    ['203.0.113.30', '203.0.113'],
    ['2001:db8:12::1', '2001:db8:12'],
    ['2001:0DB8:0012:0:0:0:0:1', '2001:db8:12'],
    ['2001:db8::1', '2001:db8:0'],
    ['::1', '0:0:0'],
  ])('gives the network of %s', (address, network) => {
    expect(toNetwork(address)).toBe(network);
  });
});
