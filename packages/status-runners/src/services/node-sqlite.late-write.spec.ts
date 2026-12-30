import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IPublishTarget, PublishResult } from '@stainlex/status';
import { openRequest } from '@stainlex/status/test-support/emergency-intake-requests';
import { IntakeWorld } from '@stainlex/status/test-support/emergency-intake-world';
import { requestAs } from '@stainlex/status/test-support/status-incidents-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const frontKey = 'index.html';

let folder: string;
let database: NodeSqliteStatusDatabase;
let world: IntakeWorld;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'late-write-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  world = await IntakeWorld.open(database);
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A command line that was killed while a write of it was on its way to the store. */
interface IKilledCommand {
  /** Lets the write take effect, long after its sender is gone. */
  land: () => Promise<void>;
}

/** Opens an incident from a laptop that is killed at its write of a file. */
async function killAtWrite(lateKey: string): Promise<IKilledCommand> {
  const real = world.target.openWriter();
  return new Promise((resolve) => {
    const target: IPublishTarget = {
      read: (key) => real.read(key),
      readBytes: (key) => real.readBytes(key),
      list: (prefix) => real.list(prefix),
      delete: (key) => real.delete(key),
      write: (key, body, options) => {
        if (key !== lateKey) return real.write(key, body, options);
        const land = async (): Promise<void> => {
          await real.write(key, body, options);
        };
        resolve({ land });
        // Nobody hears an answer any more.
        return new Promise(() => undefined);
      },
    };
    void world.createLaptop(target).write(openRequest);
  });
}

/** Takes the change of the killed command off the record, so that only its open pass tells of it. */
async function forgetChange(): Promise<void> {
  for (const id of await world.listFileIds()) await world.target.delete(`emergency/${id}.json`);
}

/** Expects that every file is of the edition that `publish.json` names. */
async function expectWhole(): Promise<void> {
  const { files, serial } = JSON.parse(await readText('publish.json')) as {
    files: Record<string, { entityTag: string }>;
    serial: number;
  };
  expect((JSON.parse(await readText(frontKey)) as { serial: number }).serial).toBe(serial);
  for (const [key, { entityTag }] of Object.entries(files)) {
    expect([key, world.target.files.get(key)?.entityTag]).toEqual([key, entityTag]);
  }
}

async function readText(key: string): Promise<string> {
  return (await world.target.read(key))?.text ?? '';
}

/** Whoever publishes next, within the minute. */
const publishers = {
  laptop: async (): Promise<PublishResult> => (await world.createLaptop().publish()).result,
  admin: async (): Promise<PublishResult> => (await world.publish()).result,
};

describe('a write that lands after its sender was killed (F50, tasks 1738 and 1743)', () => {
  it('never puts an older front page over a newer edition', async () => {
    const { land } = await killAtWrite(frontKey);
    world.wait(1_000);
    await world.write(openRequest);
    await land();
    await expectWhole();
  });

  it.each(['laptop', 'admin'] as const)(
    'cannot land any more once the %s has published, though there was nothing new',
    async (name) => {
      await world.publish();
      const { land } = await killAtWrite(frontKey);
      await forgetChange();
      world.wait(1_000);
      expect(await publishers[name]()).toBe(PublishResult.published);
      await land();
      await expectWhole();
    },
  );

  it.each(['laptop', 'admin'] as const)(
    'makes the %s write every file again that is not of this edition, while the other pass is open',
    async (name) => {
      await world.publish();
      await killAtWrite('publish.json');
      await forgetChange();
      // Such as a write of a second one, which a store without conditions has let through.
      await world.target.write(frontKey, new TextEncoder().encode('{"serial":1}'), {
        ...{ contentType: 'text/html', cacheControl: '' },
      });
      world.wait(1_000);
      expect(await publishers[name]()).toBe(PublishResult.published);
      await expectWhole();
      world.wait(1_000);
      await publishers[name]();
      expect(await publishers[name]()).toBe(PublishResult.unchanged);
    },
  );

  it('ends for two that publish at once, each with a change of its own', async () => {
    const { components } = world.page.services;
    await components.change(requestAs('member', 'both'), 'webhooks0001', { description: 'New' });
    const [written] = await Promise.all([world.createLaptop().write(openRequest), world.publish()]);
    expect(written.failure).toBeNull();
    await world.publish();
    await expectWhole();
  });
});
