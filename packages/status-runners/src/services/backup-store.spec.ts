import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { uploadPieceBytes } from '@stainlex/monitor-runners';
import {
  createGcsClient,
  FakeGcsServer,
  InMemoryS3ObjectClient,
} from '@stainlex/monitor-runners/test-support';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PublishStoreFailedException } from '../exceptions/publish-store-failed.exception.js';
import { FolderPublishTarget } from './folder.publish-target.js';
import { readPieces } from './read-pieces.function.js';
import { RoutingPublishTarget } from './routing.publish-target.js';

const key = 'page/2026-12-29T14-05-33Z.sqlite';
const type = 'application/vnd.sqlite3';

/** The sizes at which pieces begin and end. */
const sizes = [0, 1, uploadPieceBytes - 1, uploadPieceBytes, 2 * uploadPieceBytes + 7];

let folder: string;
let server: FakeGcsServer;
let s3Client: InMemoryS3ObjectClient;
let openStore: (address: string) => RoutingPublishTarget;

/** Writes a file whose every part differs, and gives its pieces and its bytes. */
async function makeFile(size: number): Promise<[AsyncIterable<Uint8Array>, Buffer]> {
  const bytes = Buffer.alloc(size);
  for (let at = 0; at + 4 <= size; at += 4_096) bytes.writeUInt32LE(at, at);
  const path = join(folder, `source-${String(size)}`);
  await writeFile(path, bytes);
  return [{ [Symbol.asyncIterator]: () => readPieces(path) }, bytes];
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'backup-store-'));
  server = new FakeGcsServer();
  const gcsClient = createGcsClient(await server.start());
  s3Client = new InMemoryS3ObjectClient();
  openStore = (address): RoutingPublishTarget =>
    new RoutingPublishTarget(address, { s3Client, gcsClient, startDirectory: folder });
});

afterEach(async () => {
  await server.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the private store of the backups (F50, task 1769)', () => {
  it.each(['s3://acme/status', 'gs://acme/status', './backups'])(
    'keeps a file of any size in pieces in %s',
    async (address) => {
      const store = openStore(address);
      for (const size of sizes) {
        const [pieces, bytes] = await makeFile(size);
        await store.writePieces(key, pieces, type);

        const kept = await store.readBytes(key);
        expect(bytes.equals(kept ?? new Uint8Array(3))).toBe(true);
        await expect(store.list('page/')).resolves.toMatchObject([{ key, sizeBytes: size }]);
      }
    },
  );

  it('reads a large file one piece at a time', async () => {
    const [pieces] = await makeFile(2 * uploadPieceBytes + 7);
    const pieceSizes: number[] = [];
    for await (const piece of pieces) pieceSizes.push(piece.byteLength);

    expect(pieceSizes).toEqual([uploadPieceBytes, uploadPieceBytes, 7]);
  });

  it('keeps the file there was when Cloud Storage refuses a piece, and names the refusal', async () => {
    const store = openStore('gs://acme/status');
    const [first, bytes] = await makeFile(9);
    await store.writePieces(key, first, type);
    const [second] = await makeFile(3 * uploadPieceBytes);
    const refusing: AsyncIterable<Uint8Array> = {
      async *[Symbol.asyncIterator]() {
        let count = 0;
        for await (const piece of second) {
          count += 1;
          if (count === 3) server.failNextWriteWith = 503;
          yield piece;
        }
      },
    };

    const writing = store.writePieces(key, refusing, type);

    await expect(writing).rejects.toThrow(PublishStoreFailedException);
    await expect(writing).rejects.toThrow('answered 503');
    expect(bytes.equals((await store.readBytes(key)) ?? new Uint8Array())).toBe(true);
  });

  it.skipIf(process.platform === 'win32')(
    'lets nobody else read a backup in a folder',
    async () => {
      const [pieces] = await makeFile(9);
      await new FolderPublishTarget(join(folder, 'backups')).writePieces(key, pieces);

      expect((await stat(join(folder, 'backups', key))).mode & 0o777).toBe(0o600);
    },
  );

  it('gives a folder a large file whole, or not at all', async () => {
    const target = new FolderPublishTarget(join(folder, 'backups'));
    const [pieces, bytes] = await makeFile(uploadPieceBytes + 1);
    await target.writePieces(key, pieces);
    const broken: AsyncIterable<Uint8Array> = {
      async *[Symbol.asyncIterator]() {
        yield await Promise.resolve(new Uint8Array(100));
        throw new Error('The disk is lost.');
      },
    };

    await expect(target.writePieces(key, broken)).rejects.toThrow('The disk is lost.');

    expect(bytes.equals(await readFile(join(folder, 'backups', key)))).toBe(true);
  });
});
