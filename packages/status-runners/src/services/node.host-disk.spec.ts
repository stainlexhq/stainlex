import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { IDiskStatistics } from '../interfaces/i-disk-statistics.js';
import { toKeylessAddress } from './keyless-address.function.js';
import { NodeHostDisk } from './node.host-disk.js';

/** @returns a system on which the folder's disk has this type. */
function answerType(type: number): () => Promise<IDiskStatistics> {
  return () => Promise.resolve({ bavail: 3, bsize: 4096, type });
}

describe('NodeHostDisk (F50, task 1774)', () => {
  it('says how much is free on a disk of the machine', async () => {
    const { freeBytes, networkKind } = await new NodeHostDisk(tmpdir()).read();

    expect(freeBytes).toBeGreaterThan(0);
    expect(networkKind).toBeNull();
  });

  it.each([
    ['linux', '/state', 0x6969, 'NFS'],
    // As a 32-bit system gives it.
    ['linux', '/state', 0xff534d42 - 2 ** 32, 'SMB'],
    ['linux', '/state', 0xef53, null],
    ['darwin', '/state', 0x6969, null],
    ['win32', String.raw`\\server\share`, 0, 'a Windows share'],
    ['win32', String.raw`C:\state`, 0, null],
  ] as const)('knows on %s that %s with type %s is %s', async (platform, folder, type, kind) => {
    await expect(new NodeHostDisk(folder, platform, answerType(type)).read()).resolves.toEqual({
      freeBytes: 3 * 4096,
      networkKind: kind,
    });
  });

  it('names the folder that cannot be looked at', async () => {
    const folder = join(tmpdir(), 'no-such-folder', 'state');

    await expect(new NodeHostDisk(folder).read()).rejects.toThrow('ENOENT');
  });
});

describe('toKeylessAddress (F50, task 1774)', () => {
  it.each([
    ['s3://acme/a', undefined, 'https://acme.s3.amazonaws.com/a/history/feed/eu-west.json'],
    ['s3://acme', 'https://x.example.com/', 'https://x.example.com/acme/history/feed/eu-west.json'],
    ['gs://acme', '', 'https://storage.googleapis.com/acme/history/feed/eu-west.json'],
    ['./monitor', undefined, null],
  ])('gives the address of a file in %s with the endpoint %s', (address, endpoint, expected) => {
    expect(toKeylessAddress(address, 'history/feed/eu-west.json', endpoint)).toBe(expected);
  });
});
