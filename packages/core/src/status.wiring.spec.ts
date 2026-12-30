import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type * as statusServerPackage from '@stainlex/status-server';
import { describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from './core.module.js';

const serverLoads = vi.hoisted(() => ({ count: 0 }));

vi.mock('@stainlex/status-server', async (importOriginal) => {
  serverLoads.count += 1;
  return importOriginal<typeof statusServerPackage>();
});

describe('createStatusCore (F50, task 1720)', () => {
  it('loads the server package only when a command asks for the admin', async () => {
    const status = await createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).loadStatus();

    expect(status.statusModule).toHaveProperty('createStore');
    expect(serverLoads.count).toBe(0);

    const databasePath = join(tmpdir(), 'no-such-folder', 'status.sqlite');
    const publicUrl = 'https://status.example.com';
    const page = { databasePath, publicUrl };
    await expect(
      status.publish({
        ...page,
        ...{
          storeAddress: './page',
          directory: tmpdir(),
          isOtherStore: false,
          ownStore: null,
          isOlderAllowed: false,
          isDryRun: false,
          isPlain: false,
        },
      }),
    ).rejects.toThrow(databasePath);
    await expect(
      status.preview({
        ...page,
        ...{ publishTo: './page', configDirectory: tmpdir() },
        folder: join(tmpdir(), 'no-such-preview'),
      }),
    ).rejects.toThrow(databasePath);
    const emergency = {
      ...{ storeAddress: './no-such-page', directory: tmpdir(), onDiagnostic: vi.fn() },
      ...{ commandArguments: [], publishArguments: [] },
    };
    const publisher = await status.openEmergencyPublisher(emergency);
    await expect(publisher.readPage()).rejects.toThrow('publish.json');
    await expect(
      status.publishWithoutAdmin({
        ...emergency,
        movedFrom: null,
        isDryRun: false,
        isDrill: false,
        isPlain: false,
      }),
    ).rejects.toThrow('publish.json');
    expect(serverLoads.count).toBe(0);

    await expect(status.loadServerModule()).resolves.toHaveProperty('createAdminHandler');
    expect(serverLoads.count).toBe(1);
  });
});
