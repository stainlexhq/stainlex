import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type ISubscriberTestRow,
  readerAddress,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';
import { LeaveRecordService } from './leave-record.service.js';
import { RestoreMarkService } from './restore-mark.service.js';

const stayingAddress = 'staying@example.com';
const minuteMs = 60_000;

/** The people of a backup, as its database has them. */
interface IPeopleCopy {
  subscribers: readonly ISubscriberTestRow[];
  suppressed: ReadonlyArray<Record<string, string | number | null>>;
}

let files: InMemoryPublishTarget;
let world: SubscriberWorld;

/** @returns what a server that starts now does with the notes, once a minute. */
function startServer(target: InMemoryPublishTarget | null = files): LeaveRecordService {
  return new LeaveRecordService(world.access.server.store, target, world.access.clock);
}

/** Copies the people, as a backup does. */
async function backUp(): Promise<IPeopleCopy> {
  return {
    subscribers: await world.listSubscribers(),
    suppressed: await world.read('SELECT * FROM suppression'),
  };
}

/** @returns the statement's text that writes rows back as they were. */
function toInsert(table: string, row: object): string {
  const cells = Object.values(row).map((cell) =>
    typeof cell === 'string' ? `'${cell.replaceAll("'", "''")}'` : String(cell),
  );
  return `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${cells.join(', ')})`;
}

/** Puts the people of a backup in the place of those there are, and marks the database as `status restore` does. */
async function restore({ subscribers, suppressed }: IPeopleCopy): Promise<void> {
  for (const table of ['notice', 'subscriber', 'suppression']) {
    await world.write(`DELETE FROM ${table}`);
  }
  for (const row of subscribers) await world.write(toInsert('subscriber', row));
  for (const row of suppressed) await world.write(toInsert('suppression', row));
  const { clock, parts, server } = world.access;
  await new RestoreMarkService(server.store, clock, parts.random).markRestored('page');
}

/** Notes that an owner has looked at the restored page. */
async function confirmRestored(): Promise<void> {
  await world.write('UPDATE publication SET takenInAt = 1, restoredAt = NULL');
}

/** Queues an update about an incident to everybody who is there, and sends what may be sent. */
async function sendNews(id: string): Promise<string[]> {
  world.mailer.mails.length = 0;
  const now = String(world.access.clock.now().getTime());
  await world.write(`INSERT INTO notice
    (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
    SELECT '${id}' || id, 'page', 'subscriber', id, 'manage', '${id}', 1, '{}', ${now}, ${now} FROM subscriber`);
  await world.write(`INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
    SELECT '${id}' || id, id, 'waiting', ${now} FROM subscriber`);
  world.access.clock.advance(1_000);
  await world.createMailPart().run();
  return world.mailer.mails.map(({ to }) => to).sort();
}

async function listAddresses(): Promise<string[]> {
  return (await world.listSubscribers()).map(({ address }) => address).sort();
}

beforeEach(async () => {
  files = new InMemoryPublishTarget();
  world = await SubscriberWorld.open(true, files);
});

afterEach(async () => {
  await world.close();
});

describe('LeaveRecordService (F50, task 1809)', () => {
  it('applies the leaves made after the backup before any mail', async () => {
    const token = await world.subscribe(readerAddress);
    await world.subscribe(stayingAddress);
    const backup = await backUp();
    world.access.clock.advance(minuteMs);
    await world.leave(token);
    await world.finishWork();

    await restore(backup);
    await confirmRestored();
    expect(await listAddresses()).toEqual([readerAddress, stayingAddress]);
    // The owner was quicker than the server, and still nobody gets anything.
    expect(await sendNews('early')).toEqual([]);

    await startServer().run();
    expect(await listAddresses()).toEqual([stayingAddress]);
    expect(await sendNews('late')).toEqual([stayingAddress, stayingAddress]);
    expect(await world.read('SELECT addressHash, reason FROM suppression')).toEqual([
      { addressHash: await world.hash(readerAddress), reason: 'left' },
    ]);
  });

  it('still leaves when the private store is down, and writes it later', async () => {
    const server = startServer();
    await server.run();
    const token = await world.subscribe(readerAddress);
    const backup = await backUp();
    files.fault = PublishTargetFault.refuseAll;
    const answer = await world.leave(token);
    await world.finishWork();

    expect(await answer.text()).toContain('You get no more status updates');
    expect(await listAddresses()).toEqual([]);
    expect(files.files.size).toBe(0);
    expect(world.logLines).toEqual([]);
    const failure = await server.run().catch((error: unknown) => String(error));
    expect(failure).toContain('tries again every minute');
    expect(failure).not.toContain(await world.hash(readerAddress));

    files.fault = null;
    await server.run();
    expect(files.files.size).toBe(1);
    await server.run();
    expect(files.calls.filter(({ operation }) => operation === 'write')).toHaveLength(3);
    await restore(backup);
    await startServer().run();
    expect(await listAddresses()).toEqual([]);
  });

  it('has the note in the private store right after the answer, with nothing in it but a keyed hash', async () => {
    const token = await world.subscribe(readerAddress);
    const leftAtMs = world.access.clock.now().getTime();
    await world.leave(token);
    expect(files.files.size).toBe(0);
    await world.finishWork();

    const [[key, file] = ['', undefined], ...others] = [...files.files];
    expect(others).toEqual([]);
    expect(key).toBe(`leaves/page/${await world.hash(readerAddress)}-${String(leftAtMs)}-left`);
    const text = new TextDecoder().decode(file?.bytes);
    for (const trace of ['example.com', token]) expect(`${key} ${text}`).not.toContain(trace);
    expect(world.access.publishTarget.files.size).toBe(0);
    expect(await world.read('SELECT * FROM change')).toEqual([]);
  });

  it('brings nobody back in a second restore, nor in one of an older backup', async () => {
    const first = await world.subscribe(readerAddress);
    const oldBackup = await backUp();
    world.access.clock.advance(minuteMs);
    const second = await world.subscribe(stayingAddress);
    const newBackup = await backUp();
    await world.leave(first);
    await world.finishWork();

    await restore(newBackup);
    await startServer().run();
    await world.leave(second);
    await world.finishWork();
    for (const backup of [newBackup, oldBackup, oldBackup]) {
      await restore(backup);
      await startServer().run();
      expect(await listAddresses()).toEqual([]);
      expect(await world.read('SELECT * FROM suppression')).toHaveLength(2);
    }
  });

  it('keeps whoever signed up again on purpose, whatever the clock said', async () => {
    const token = await world.subscribe(readerAddress);
    const oldBackup = await backUp();
    await world.leave(token);
    await world.finishWork();
    // The server's clock was ahead, and somebody has put it right.
    world.access.clock.advance(-60 * minuteMs);
    const newToken = await world.subscribe(readerAddress);
    const newBackup = await backUp();

    await restore(newBackup);
    await startServer().run();
    expect(await listAddresses()).toEqual([readerAddress]);
    expect(await world.read('SELECT * FROM suppression')).toEqual([]);

    await world.leave(newToken);
    await world.finishWork();
    for (const backup of [newBackup, oldBackup]) {
      await restore(backup);
      await startServer().run();
      expect(await listAddresses()).toEqual([]);
    }
  });

  it('does not take a typed address for the wish of its person', async () => {
    const token = await world.subscribe(readerAddress);
    await world.leave(token);
    await world.finishWork();
    world.access.clock.advance(minuteMs);
    await world.signUp(readerAddress);
    await restore(await backUp());
    await startServer().run();

    expect(await world.read('SELECT state FROM subscriber')).toEqual([{ state: 'unconfirmed' }]);
    expect(await world.read('SELECT addressHash FROM suppression')).toEqual([
      { addressHash: await world.hash(readerAddress) },
    ]);
  });

  it('sends nothing after a restore while the notes cannot be read, and says so', async () => {
    await world.subscribe(stayingAddress);
    await restore(await backUp());
    await confirmRestored();
    files.fault = PublishTargetFault.refuseAll;
    const server = startServer();
    await expect(server.run()).rejects.toThrow('No email goes to subscribers after a restore');
    expect(await sendNews('early')).toEqual([]);

    files.fault = null;
    await server.run();
    expect(await sendNews('late')).toHaveLength(2);
  });

  it('holds the mail without a private store until an owner has pressed, also when a store is added then', async () => {
    const token = await world.subscribe(readerAddress);
    const backup = await backUp();
    await world.leave(token);
    await world.finishWork();
    await restore(backup);
    await startServer(null).run();

    // The owner does as Home says, and the store does not answer yet.
    files.fault = PublishTargetFault.refuseAll;
    await confirmRestored();
    const server = startServer();
    await expect(server.run()).rejects.toThrow('No email goes to subscribers after a restore');
    expect(await sendNews('early')).toEqual([]);

    files.fault = null;
    await server.run();
    expect(await listAddresses()).toEqual([]);
  });

  it('holds the mail and warns while the store is not the one of the backup', async () => {
    const first = await world.subscribe(readerAddress);
    const second = await world.subscribe(stayingAddress);
    await world.leave(first);
    await world.finishWork();
    const backup = await backUp();
    world.access.clock.advance(minuteMs);
    await world.leave(second);
    await world.finishWork();
    await restore(backup);
    await confirmRestored();

    const wrongStore = new InMemoryPublishTarget();
    const wrongServer = startServer(wrongStore);
    for (const time of ['first', 'second']) {
      await expect(wrongServer.run(), time).rejects.toThrow('that the backup came from');
      expect(await sendNews(time)).toEqual([]);
    }
    expect(wrongStore.files.size).toBe(0);

    await startServer().run();
    expect(await listAddresses()).toEqual([]);
  });

  it('does not take a leave made since the restore for a note of the right store', async () => {
    const [first, second] = [
      await world.subscribe(readerAddress),
      await world.subscribe(stayingAddress),
    ];
    await world.leave(first);
    await world.finishWork();
    const notes = new Map(files.files);
    world.access.clock.advance(minuteMs);
    await restore(await backUp());
    // The server was started with an empty store, and somebody leaves.
    files.files.clear();
    world.access.clock.advance(minuteMs);
    await world.leave(second);
    await world.finishWork();
    expect(files.files.size).toBe(1);
    await expect(startServer().run()).rejects.toThrow('that the backup came from');

    notes.forEach((file, key) => files.files.set(key, file));
    await expect(startServer().run()).resolves.toBeUndefined();
  });

  it('takes out whoever leaves at the lost server while the restored one runs, until an owner has pressed', async () => {
    const token = await world.subscribe(readerAddress);
    await world.subscribe(stayingAddress);
    const backup = await backUp();
    await restore(backup);
    const server = startServer();
    await server.run();
    expect(await listAddresses()).toEqual([readerAddress, stayingAddress]);

    // The old server still answers the links in its emails, and writes to the same store.
    await world.leave(token);
    await world.finishWork();
    await restore(backup);
    await confirmRestored();
    expect(await sendNews('early')).toEqual([]);
    await server.run();
    expect(await listAddresses()).toEqual([stayingAddress]);
    expect(await sendNews('late')).toEqual([stayingAddress, stayingAddress]);
    const readCount = files.calls.filter(({ operation }) => operation === 'list').length;
    await server.run();
    expect(files.calls.filter(({ operation }) => operation === 'list')).toHaveLength(readCount);
  });

  it('lets the mail go on without a private store, since then nobody can know', async () => {
    await world.subscribe(stayingAddress);
    await restore(await backUp());
    await confirmRestored();
    await startServer(null).run();
    expect(await sendNews('late')).toEqual([stayingAddress]);
  });

  it('takes the leavers out of an old copy that somebody put in place by hand', async () => {
    const token = await world.subscribe(readerAddress);
    const { subscribers } = await backUp();
    await world.leave(token);
    await world.finishWork();
    await world.write('DELETE FROM suppression');
    for (const row of subscribers) await world.write(toInsert('subscriber', row));

    await startServer().run();
    expect(await listAddresses()).toEqual([]);
  });

  it('writes the notes again to a new or emptied private store, and only once', async () => {
    const token = await world.subscribe(readerAddress);
    await world.leave(token);
    await world.finishWork();
    files.files.clear();
    files.files.set('leaves/page/a file of somebody', {
      ...{ bytes: new Uint8Array(), entityTag: 'a', modifiedAt: new Date(0) },
      ...{ contentType: '', cacheControl: '' },
    });

    const server = startServer();
    await server.run();
    await server.run();
    expect(files.files.size).toBe(2);
    expect(files.calls.filter(({ operation }) => operation === 'write')).toHaveLength(2);
    expect(files.calls.filter(({ operation }) => operation === 'list')).toHaveLength(1);
  });
});
