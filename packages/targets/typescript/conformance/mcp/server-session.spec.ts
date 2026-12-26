import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { failAfter, waitForAddress } from './server-session';

describe('waitForAddress', () => {
  it('gives the loopback address the server logs, and keeps every line', async () => {
    const stderr = new PassThrough();
    const log: string[] = [];
    const address = waitForAddress(stderr, log);
    stderr.write('Starting.\nListening on http://127.0.0.1:4000. Stop it with Ctrl+C.\n');

    await expect(address).resolves.toBe('http://127.0.0.1:4000');
    expect(log[0]).toBe('Starting.');
  });

  it('fails at once when the server listens elsewhere, with the line that says so', async () => {
    const stderr = new PassThrough();
    const address = waitForAddress(stderr, []);
    stderr.write('Listening on http://0.0.0.0:4000\n');

    await expect(address).rejects.toThrow('Listening on http://0.0.0.0:4000');
  });

  it('fails with the log when the server ends before it listens', async () => {
    const stderr = new PassThrough();
    const address = waitForAddress(stderr, []);
    stderr.end('The key is missing.\n');

    await expect(address).rejects.toThrow('The key is missing.');
  });
});

describe('failAfter', () => {
  it('rejects at the limit with what the server has logged by then', async () => {
    const log: string[] = [];
    const limit = failAfter(20, log);
    log.push('Waiting for the API.');

    await expect(limit).rejects.toThrow('within 20 ms');
    await expect(limit).rejects.toThrow('Waiting for the API.');
  });
});
