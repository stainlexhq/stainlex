import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';

import { FakeClock } from '@stainlex/monitor/test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from './core.module.js';

const sockets = new Set<Socket>();
let server: Server | undefined;

/** Starts a store, and points the variables of the page's store to it. */
async function startStore(answer: (socket: Socket) => void): Promise<void> {
  const started = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    answer(socket);
  });
  server = started;
  await new Promise<void>((resolve) => {
    started.listen(0, '127.0.0.1', resolve);
  });
  const { port } = started.address() as AddressInfo;
  vi.stubEnv('STAINLEX_STATUS_S3_ENDPOINT', `http://127.0.0.1:${String(port)}`);
  vi.stubEnv('STAINLEX_STATUS_S3_ACCESS_KEY_ID', 'key');
  vi.stubEnv('STAINLEX_STATUS_S3_SECRET_ACCESS_KEY', 'secret');
}

/** Reads the page of the store without the admin. */
async function readPage(): Promise<unknown> {
  const status = await createStainlexCore({
    clock: new FakeClock(new Date('2026-12-29T10:00:00.000Z')),
    random: { nextFloat: () => 0.5 },
  }).loadStatus();
  const publisher = await status.openEmergencyPublisher({
    ...{ storeAddress: 's3://acme-status', directory: '.', onDiagnostic: vi.fn() },
    ...{ commandArguments: [], publishArguments: [] },
  });
  return publisher.readPage();
}

afterEach(async () => {
  vi.unstubAllEnvs();
  sockets.forEach((socket) => socket.destroy());
  sockets.clear();
  await new Promise((resolve) => server?.close(resolve));
});

describe('createStatusEmergencyService (F50, task 1741)', () => {
  it('gives up on a store that never answers in about ten seconds', async () => {
    await startStore(() => undefined);
    const startedAt = performance.now();
    await expect(readPage()).rejects.toThrow('publish.json');
    expect(performance.now() - startedAt).toBeLessThan(12_000);
  }, 30_000);

  it('waits for a store that is slow and goes on answering', async () => {
    const body = '{"schemaVersion":99}';
    await startStore((socket) => {
      socket.once('data', () => {
        const head = `HTTP/1.1 200 OK\r\nETag: "a"\r\nContent-Length: ${String(body.length)}\r\nConnection: close\r\n\r\n`;
        const pieces = [head, ...body];
        const timer = setInterval(() => {
          const piece = pieces.shift();
          if (piece === undefined) clearInterval(timer);
          else socket.write(piece);
        }, 500);
      });
    });
    // It is read to its end after about ten seconds: only then is its version known.
    await expect(readPage()).rejects.toThrow('newer stainlex');
  }, 30_000);
});
