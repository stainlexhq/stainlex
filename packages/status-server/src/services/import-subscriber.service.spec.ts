import { hashSubscriberAddress, type IStatusStatement, LeaseName } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IImportedSubscribers } from '../interfaces/i-imported-subscribers.js';
import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import { testPage } from '../test-support/screen-browser.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';
import type { ISubscriberTestRow } from '../test-support/subscriber-world.spec-support.js';

const createdAt = '2025-05-01T10:00:00Z';
const createdMs = Date.parse(createdAt);

let world: ImportWorld;

/** Opens a page with the components of the recorded account, as task 1803 brings them, beside an account of these people. */
async function openWith(people: Partial<IStandInAccount>): Promise<void> {
  const account = {
    ...{ ...readRecordedAccount(), active: [], quarantined: [], unsubscribed: [] },
    ...people,
  };
  world = await ImportWorld.open(account);
  await world.access.server.database.writeBatch([
    testPage,
    {
      sql: `INSERT INTO componentGroup (id, pageId, name, position, createdAt, updatedAt)
        VALUES ('group0000001', 'page', 'Payments', 0, 0, 0)`,
      values: [],
    },
    ...account.components
      .filter(({ group }) => !group)
      .map(({ group_id, id, name }) => ({
        sql: `INSERT INTO component (id, pageId, name, groupId, position, createdAt, updatedAt)
          VALUES (?1, 'page', ?2, ?3, 0, 0, 0)`,
        values: [id, name, group_id],
      })),
  ]);
}

beforeEach(() => openWith({}));
afterEach(() => world.close());

/** Opens another account. */
async function reopenWith(people: Partial<IStandInAccount>): Promise<void> {
  await world.close();
  await openWith(people);
}

/** @returns somebody at Statuspage. */
function person(id: string, fields: Partial<IStatuspageSubscriber> = {}): IStatuspageSubscriber {
  const [one] = createPeople(1, { created_at: createdAt });
  if (one === undefined) throw new Error('Nobody was made.');
  return { ...one, id, email: `${id}@example.com`, ...fields };
}

/** Reads the account afresh and imports its people. */
async function importAll(choice?: OldSubscriberChoice): Promise<IImportedSubscribers> {
  const { importId } = await world.read();
  if (choice !== undefined) await world.choices.save(importId, choice);
  return world.subscribers.write(importId).finally(() => world.staging.discard(importId));
}

function read<TRow extends object>(sql: string): Promise<TRow[]> {
  return world.access.server.store.reader.readAll<TRow>({ sql, values: [] });
}

function listSubscribers(): Promise<ISubscriberTestRow[]> {
  return read<ISubscriberTestRow>('SELECT * FROM subscriber ORDER BY id');
}

/** @returns everything an import of people can write. */
function readAll(): Promise<object[][]> {
  const tables = ['subscriber', 'subscriberComponent', 'suppression', 'notice', 'delivery'];
  return Promise.all(
    [...tables, 'importedRow', 'change'].map((table) =>
      read(`SELECT * FROM ${table} ORDER BY 1, 2`),
    ),
  );
}

async function run(sql: string): Promise<void> {
  await world.access.server.store.outsideWrites.write([{ sql, values: [] }]);
}

function hash(name: string): Promise<string> {
  return hashSubscriberAddress('k', `${name}@example.com`);
}

describe('ImportSubscriberService (F50, task 1806)', () => {
  it('leaves unconfirmed people behind', async () => {
    const counts = {
      ...readRecordedAccount().counts,
      email: { active: 1, unconfirmed: 2, quarantined: 0, total: 3 },
    };
    await reopenWith({ active: [person('ada000000000')], counts });
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    await world.subscribers.write(importId);

    const rows = await listSubscribers();
    expect(rows.map(({ id, state }) => [id, state])).toEqual([['ada000000000', 'active']]);
    expect(
      report?.lines.find(({ subject }) => subject === ImportSubject.unconfirmedSubscribers),
    ).toMatchObject({ count: 2, outcome: ImportOutcome.left });
    // Nobody's address is even asked for.
    expect(world.statuspage.paths.filter((path) => path.includes('state=unconfirmed'))).toEqual([]);
  });

  it('keeps people who left out, as a hash', async () => {
    await reopenWith({ active: [person('ada000000000')], unsubscribed: [person('bob000000000')] });
    await importAll();

    expect((await listSubscribers()).map(({ id }) => id)).toEqual(['ada000000000']);
    expect(await read('SELECT addressHash, reason, recordedAt FROM suppression')).toEqual([
      { addressHash: await hash('bob000000000'), reason: 'left', recordedAt: null },
    ]);
    expect(JSON.stringify(await readAll())).not.toContain('bob000000000@');
  });

  it('holds SMS and webhook people until their channel ships', async () => {
    const endpoint = 'https://hooks.example.com/status';
    await reopenWith({
      active: [
        person('asms00000000', {
          mode: 'sms',
          email: null,
          display_phone_number: '+44 20 7946 0000',
        }),
        person('bhook0000000', { mode: 'webhook', email: 'keeper@example.com', endpoint }),
        person('cteams000000', { mode: 'teams', email: null, endpoint: `${endpoint}/teams` }),
        // Of these two Statuspage does not say where they are told.
        person('dteams000000', { mode: 'teams', email: null }),
        person('eslack000000', { mode: 'slack', email: null, obfuscated_channel_name: '#s***l' }),
      ],
    });
    const { counts } = await importAll();

    const rows = await listSubscribers();
    expect(rows.map(({ address, id, state }) => [id, state, address])).toEqual([
      ['asms00000000', 'held', '+442079460000'],
      ['bhook0000000', 'held', endpoint],
      ['cteams000000', 'held', `${endpoint}/teams`],
    ]);
    expect(counts).toMatchObject({ held: 3, added: 0 });
    expect(await read('SELECT * FROM notice')).toEqual([]);
  });

  it('keeps what people chose, when they came and their proof, under their id there', async () => {
    await reopenWith({
      active: [
        person('ada000000000', { email: 'Ada000000000@Example.com' }),
        person('bob000000000', { components: ['component002', 'component005', 'goneForGood1'] }),
        person('cyd000000000', { components: ['group0000001'] }),
        person('dan000000000', { components: ['group0000001', 'component004'] }),
        person('eli000000000', { components: ['goneForGood1'] }),
      ],
      quarantined: [person('fay000000000', { quarantined_at: '2026-12-01T00:00:00Z' })],
    });
    await importAll();

    const rows = await listSubscribers();
    expect(rows[0]).toMatchObject({
      ...{
        id: 'ada000000000',
        address: 'ada000000000@example.com',
        state: 'active',
        isWholePage: 1,
      },
      ...{ createdAt: createdMs, confirmedAt: createdMs, quarantinedAt: null },
    });
    expect(JSON.parse(rows[0]?.consentJson ?? '')).toEqual({
      at: createdMs,
      text: 'Confirmed in Atlassian Statuspage.',
      source: 'Imported from Statuspage, created on 1 May 2025',
    });
    expect(rows.at(-1)).toMatchObject({
      ...{
        id: 'fay000000000',
        state: 'quarantined',
        quarantinedAt: Date.parse('2026-12-01T00:00:00Z'),
      },
    });
    const chosen = await read<{ line: string }>(
      "SELECT subscriberId || ' ' || componentId AS line FROM subscriberComponent ORDER BY 1",
    );
    expect(chosen.map(({ line }) => line)).toEqual([
      ...[
        'bob000000000 component002',
        'bob000000000 component005',
        'cyd000000000 component002',
        'cyd000000000 component004',
      ],
      'dan000000000 component004',
    ]);
    // Whoever chose only what is gone does not hear of everything instead.
    expect(rows.find(({ id }) => id === 'eli000000000')).toMatchObject({ isWholePage: 0 });
  });

  it('writes nobody before it is said what becomes of those who may never have been asked', async () => {
    const old = person('old000000000', { created_at: '2023-05-01T10:00:00Z' });
    await reopenWith({ active: [person('ada000000000'), old] });
    await expect(importAll()).rejects.toMatchObject({ code: 'importQuestionOpen' });
    expect((await readAll()).flat()).toEqual([]);

    await importAll(OldSubscriberChoice.ask);
    const [ada, asked] = await listSubscribers();
    expect(ada).toMatchObject({ id: 'ada000000000', state: 'active' });
    expect(asked).toMatchObject({ id: 'old000000000', state: 'unconfirmed', confirmedAt: null });
    expect(
      await read("SELECT kind, externalId FROM importedRow WHERE kind <> 'subscriber'"),
    ).toEqual([{ kind: 'waitingQuestion', externalId: 'old000000000' }]);

    // They were not asked yet, and the team thinks better of it.
    await importAll(OldSubscriberChoice.keep);
    const kept = (await listSubscribers())[1];
    expect(kept).toMatchObject({
      ...{ id: 'old000000000', state: 'active', confirmedAt: Date.parse(old.created_at) },
    });
    expect(kept?.consentJson).toContain('The team chose to keep them.');
  });

  it('does not keep somebody after all who was asked and has not said yes', async () => {
    await reopenWith({ active: [person('old000000000', { created_at: '2023-05-01T10:00:00Z' })] });
    await importAll(OldSubscriberChoice.ask);
    await run(`UPDATE importedRow SET kind = 'askedQuestion'`);
    expect((await importAll(OldSubscriberChoice.keep)).counts).toMatchObject({ known: 1 });
    await run('DELETE FROM subscriber');

    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    expect(report?.question).toBeNull();
    expect(
      report?.lines.find(({ subject }) => subject === ImportSubject.peopleAskedBefore),
    ).toMatchObject({ count: 1 });
    await world.choices.save(importId, OldSubscriberChoice.keep);
    await world.subscribers.write(importId);
    expect(await listSubscribers()).toEqual([]);
  });

  it('changes nothing the second time, and sends nothing', async () => {
    await reopenWith({
      active: [
        person('ada000000000', { components: ['component005'] }),
        person('old000000000', { created_at: '2023-05-01T10:00:00Z' }),
        person('hook00000000', { mode: 'webhook', endpoint: 'https://hooks.example.com/status' }),
      ],
      quarantined: [person('fay000000000')],
      unsubscribed: [person('bob000000000')],
    });
    await importAll(OldSubscriberChoice.ask);
    // An edit made here stays.
    await run(`UPDATE subscriber SET isWholePage = 1 WHERE id = 'ada000000000'`);
    const before = await readAll();
    world.access.clock.advance(3_600_000);
    const { counts, oldCount } = await importAll();

    expect(await readAll()).toEqual(before);
    expect(counts).toMatchObject({ known: 4, added: 0, asked: 0, held: 0, setAside: 0 });
    // Nor has the question to be answered again.
    expect(oldCount).toBe(0);
    expect(await read('SELECT * FROM notice')).toEqual([]);
    expect(await read("SELECT 1 FROM change WHERE actorKind = 'import'")).toHaveLength(1);
  });

  it('never brings back whoever left here or was deleted here, however they are spelled', async () => {
    await reopenWith({
      active: [
        person('ada000000000', { email: 'ADA000000000@example.com' }),
        person('bob000000000'),
        person('cyd000000000'),
      ],
      quarantined: [person('dan000000000')],
    });
    for (const [name, reason] of Object.entries({
      ada000000000: 'left',
      bob000000000: 'deleted',
      dan000000000: 'left',
    })) {
      await run(
        `INSERT INTO suppression (addressHash, at, reason) VALUES ('${await hash(name)}', 1, '${reason}')`,
      );
    }
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    const { counts } = await world.subscribers.write(importId);

    expect((await listSubscribers()).map(({ id }) => id)).toEqual(['cyd000000000']);
    expect(counts).toMatchObject({ added: 1, left: 3 });
    const findLine = (subject: ImportSubject): object | undefined =>
      report?.lines.find((one) => one.subject === subject);
    expect(findLine(ImportSubject.emailSubscribers)).toMatchObject({ count: 1 });
    expect(findLine(ImportSubject.peopleWhoLeftHere)).toMatchObject({
      ...{ count: 3, title: '3 people who left here', code: 'Status/ImportIncomplete' },
    });
  });

  it('keeps somebody out who leaves at the very moment of the writing', async () => {
    await reopenWith({ active: [person('ada000000000'), person('bob000000000')] });
    const adaHash = await hash('ada000000000');
    const { importId } = await world.read();
    const { outsideWrites } = world.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    let hasLeft = false;
    outsideWrites.write = async (statements): Promise<number[]> => {
      if (!hasLeft) {
        hasLeft = true;
        const sql = "INSERT INTO suppression (addressHash, at, reason) VALUES (?1, 1, 'left')";
        await write([{ sql, values: [adaHash] }]);
      }
      return write(statements);
    };
    const { counts } = await world.subscribers.write(importId);

    expect((await listSubscribers()).map(({ id }) => id)).toEqual(['bob000000000']);
    expect(counts.added).toBe(1);
  });

  it('takes out whoever left there after the first import, and nobody who signed up here', async () => {
    const { account } = world.statuspage;
    account.active = [
      person('ada000000000'),
      person('bob000000000'),
      person('cyd000000000'),
      person('eli000000000'),
    ];
    await importAll();
    // Bob and Dan signed up here by themselves.
    await run(
      `UPDATE subscriber SET consentJson = json_set(consentJson, '$.isOwn', json('true')), id = 'own1' WHERE id = 'bob000000000'`,
    );
    await run(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt,
          confirmedAt, consentJson)
        VALUES ('own2', 'page', 'email', 'dan000000000@example.com', '${await hash('dan000000000')}', 'active', 1, 'own2', 1, 1,
          '{"isOwn":true}')`,
    );
    account.unsubscribed = [
      ...[person('ada000000000'), person('bob000000000'), person('dan000000000')],
      // Cyd came back there, under a new id. Eli left while the lists were read.
      ...[person('cydbefore000', { email: 'cyd000000000@example.com' }), person('eli000000000')],
    ];
    account.active = [person('cyd000000000'), person('eli000000000')];
    await importAll();

    expect((await listSubscribers()).map(({ id }) => id)).toEqual(['cyd000000000', 'own1', 'own2']);
    const hashes = await read<{ addressHash: string }>('SELECT addressHash FROM suppression');
    expect(new Set(hashes.map(({ addressHash }) => addressHash))).toEqual(
      new Set([await hash('ada000000000'), await hash('eli000000000')]),
    );
  });

  it('keeps whoever left there and came back under a new id, on the first import and on the second', async () => {
    const back = person('newid0000000', { email: 'cyd000000000@example.com' });
    const before = person('oldid0000000', { email: 'cyd000000000@example.com' });
    await reopenWith({ active: [back], unsubscribed: [before] });
    // Cyd typed the address into the form here, and has not confirmed it.
    await run(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES ('form1', 'page', 'email', 'cyd000000000@example.com', '${await hash('cyd000000000')}', 'unconfirmed', 1, 'form1', 1,
          '{"source":"The form on https://status.example.com"}')`,
    );
    expect((await importAll()).counts).toMatchObject({ added: 1 });
    expect(await listSubscribers()).toMatchObject([{ id: 'form1', state: 'active' }]);
    expect(await read('SELECT * FROM suppression')).toEqual([]);

    // Somebody the first import brought, who has another id there since.
    await run('DELETE FROM subscriber');
    world.statuspage.account.unsubscribed = [];
    world.statuspage.account.active = [before];
    await importAll();
    world.statuspage.account.unsubscribed = [before];
    world.statuspage.account.active = [back];
    await importAll();
    expect(await listSubscribers()).toMatchObject([{ address: 'cyd000000000@example.com' }]);
    expect(await read('SELECT * FROM suppression')).toEqual([]);
  });

  it('lets one import write at a time, and logs it once', async () => {
    await reopenWith({ active: [person('ada000000000')] });
    const { importId } = await world.read();
    const both = await Promise.allSettled([
      world.subscribers.write(importId),
      world.subscribers.write(importId),
    ]);

    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(both.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { code: 'importUnderWay' },
    });
    expect(await read("SELECT 1 FROM change WHERE actorKind = 'import'")).toHaveLength(1);
    expect(await read('SELECT * FROM lease')).toEqual([]);
  });

  it('writes under the lease of a caller who holds it, and leaves it to them', async () => {
    await reopenWith({ active: [person('ada000000000')] });
    const { importId } = await world.read();
    const { leases } = world.access.server.store;
    const lease = await leases.take(LeaseName.import);
    await expect(world.subscribers.write(importId)).rejects.toMatchObject({
      code: 'importUnderWay',
    });
    expect(await listSubscribers()).toEqual([]);

    await world.subscribers.write(importId, lease);
    expect(await listSubscribers()).toHaveLength(1);
    expect(await read('SELECT id FROM lease')).toEqual([{ id: 'import' }]);
  });

  it('stops when another import has taken its lease', async () => {
    await reopenWith({ active: createPeople(150, { created_at: createdAt }) });
    const { importId } = await world.read();
    const { outsideWrites } = world.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    outsideWrites.write = async (statements): Promise<number[]> => {
      const counts = await write(statements);
      // Right after the first people another server takes over.
      if (statements.length > 50) {
        await write([{ sql: "UPDATE lease SET holder = 'another'", values: [] }]);
      }
      return counts;
    };
    await expect(world.subscribers.write(importId)).rejects.toMatchObject({
      code: 'importUnderWay',
    });
    expect(await listSubscribers()).toHaveLength(100);
    expect(await read('SELECT holder FROM lease')).toEqual([{ holder: 'another' }]);
  });

  it('previews with the answer that was given', async () => {
    await reopenWith({
      active: [
        person('old000000000', { created_at: '2023-05-01T10:00:00Z' }),
        person('waits0000000', { created_at: '2023-05-01T10:00:00Z' }),
      ],
    });
    // One of them was to be asked by an earlier import, and still waits here.
    await run(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES ('waits0000000', 'page', 'email', 'waits0000000@example.com', '${await hash('waits0000000')}', 'unconfirmed', 1, 'waits0000000', 1,
          '{"source":"Imported from Statuspage, created on 1 May 2023"}')`,
    );
    const { importId } = await world.read();
    await world.choices.save(importId, OldSubscriberChoice.keep);
    const report = await world.previews.createReport(importId);
    const line = report?.lines.find(({ subject }) => subject === ImportSubject.emailSubscribers);
    const { counts } = await world.subscribers.write(importId);

    expect(counts.added).toBe(2);
    expect(line?.count).toBe(2);
  });

  it('asks about whoever came before that day by the clock, however the time is written', async () => {
    await reopenWith({
      active: [
        person('tokyo0000000', { created_at: '2024-02-29T05:00:00+09:00' }),
        person('sydney000000', { created_at: '2024-02-29T06:00:00+11:00' }),
        person('after0000000', { created_at: '2024-02-28T23:00:00-05:00' }),
      ],
    });
    const { importId } = await world.read();
    expect((await world.previews.createReport(importId))?.question).toMatchObject({ count: 2 });
  });

  it('widens nobody whose choice is empty or gone, and names how many there are', async () => {
    await reopenWith({
      active: [
        person('ada000000000'),
        person('empty0000000', { components: [] }),
        person('gone00000000', { components: ['goneForGood1'] }),
        // Nothing is left to ask this one about, and the link in the mail would lead nowhere.
        person('old000000000', { components: [], created_at: '2023-05-01T10:00:00Z' }),
      ],
    });
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    await world.subscribers.write(importId);

    expect(await listSubscribers()).toMatchObject([
      ...[
        { id: 'ada000000000', isWholePage: 1 },
        { id: 'empty0000000', isWholePage: 0 },
      ],
      { id: 'gone00000000', isWholePage: 0 },
    ]);
    expect(report?.question).toBeNull();
    const line = report?.lines.find(({ title }) => title.includes('they chose is gone'));
    expect(line).toMatchObject({ count: 3, code: 'Status/ImportIncomplete' });
  });

  it('says beforehand how many it takes out, however they came', async () => {
    await reopenWith({ active: [person('ada000000000'), person('cyd000000000')] });
    await importAll();
    await run(
      `UPDATE subscriber SET consentJson = json_set(consentJson, '$.source', 'Our old list') WHERE id = 'cyd000000000'`,
    );
    const { account } = world.statuspage;
    account.active = [];
    account.unsubscribed = [person('ada000000000'), person('cyd000000000'), person('stranger0000')];
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);
    expect(await listSubscribers()).toHaveLength(2);
    const line = report?.lines.find(({ subject }) => subject === ImportSubject.peopleWhoLeft);
    expect(line).toMatchObject({ count: 3, outcome: ImportOutcome.carried });
    expect(line?.text).toContain('2 of them get status updates here, and are taken out.');

    expect(await world.subscribers.write(importId)).toMatchObject({ takenOutCount: 2 });
    expect(await listSubscribers()).toEqual([]);
  });
});

describe('ImportSubscriberService, with any list (F50, task 1806)', () => {
  it('finds everybody by the index, however many there are', async () => {
    const people = createPeople(3, { created_at: createdAt });
    await reopenWith({
      active: people,
      unsubscribed: [person('ada000000000'), person('bob000000000')],
    });
    const { database } = world.access.server;
    const statements = new Map<string, IStatusStatement>();
    const readAll = database.readAll.bind(database);
    const writeBatch = database.writeBatch.bind(database);
    const note = (statement: IStatusStatement): void =>
      void statements.set(statement.sql, statement);
    const { importId } = await world.read();
    database.readAll = <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
      note(statement);
      return readAll<TRow>(statement);
    };
    database.writeBatch = (batch): Promise<number[]> => {
      batch.forEach(note);
      return writeBatch(batch);
    };
    await world.previews.createReport(importId);
    await world.subscribers.write(importId);

    // By the page or the channel alone is everybody, too.
    const readsEverybody =
      /^SCAN (?:subscriber|suppression|importedRow|importItem|notice|delivery)\b|^SEARCH subscriber .*\(pageId=\?(?: AND channel=\?)?\)/;
    // Everybody who was ever asked may be read once, and not for each piece of the list.
    const readsAllAsked = /^SEARCH importedRow .*\(kind=\?\)/;
    const scans: string[] = [];
    for (const { sql, values } of statements.values()) {
      const plan = await readAll<{ detail: string }>({ sql: `EXPLAIN QUERY PLAN ${sql}`, values });
      const found = plan.filter(
        ({ detail }) =>
          readsEverybody.test(detail) || (sql.includes('json_each') && readsAllAsked.test(detail)),
      );
      scans.push(...found.map(({ detail }) => `${detail}: ${sql}`));
    }
    expect(statements.size).toBeGreaterThan(20);
    expect(scans).toEqual([]);
  });

  it('counts an address that nothing can be sent to', async () => {
    await reopenWith({
      active: [person('ada000000000'), person('bad000000000', { email: 'no address' })],
    });
    const { importId } = await world.read();
    const report = await world.previews.createReport(importId);

    expect(await world.subscribers.write(importId)).toMatchObject({ unusableCount: 1 });
    expect(
      report?.lines.find(({ subject }) => subject === ImportSubject.unusableAddresses)?.title,
    ).toBe('1 address that cannot be used');
  });
});

describe('ImportSubscriberService, run again (F50, task 1807)', () => {
  it('follows whoever chose something else at Statuspage and nothing here', async () => {
    const chosen = { components: ['component001'] };
    await reopenWith({
      active: [person('ada000000000', chosen), person('bob000000000'), person('cyd000000000')],
    });
    await importAll();
    const { account } = world.statuspage;
    account.active = [
      person('ada000000000', { components: ['component003', 'group0000001'] }),
      person('bob000000000'),
    ];
    account.quarantined = [person('cyd000000000', { quarantined_at: '2026-12-31T00:00:00Z' })];

    const { counts } = await importAll();

    expect(counts).toMatchObject({ refreshed: 2, known: 1, added: 0 });
    const rows = await listSubscribers();
    expect(rows.map(({ id, state }) => [id, state])).toEqual([
      ['ada000000000', 'active'],
      ['bob000000000', 'active'],
      ['cyd000000000', 'quarantined'],
    ]);
    expect(rows[2]?.quarantinedAt).toBe(Date.parse('2026-12-31T00:00:00Z'));
    // The group stands for its two components.
    expect(await read('SELECT * FROM subscriberComponent ORDER BY 1, 2')).toEqual([
      { subscriberId: 'ada000000000', componentId: 'component002' },
      { subscriberId: 'ada000000000', componentId: 'component003' },
      { subscriberId: 'ada000000000', componentId: 'component004' },
    ]);
    const before = await readAll();
    world.access.clock.advance(60_000);
    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 3 });
    expect(await readAll()).toEqual(before);
  });

  it('never widens a choice when the team moves a chosen component out of its group here', async () => {
    const chosen = { components: ['group0000001', 'component004'] };
    await reopenWith({ active: [person('dan000000000', chosen)] });
    await importAll();
    await world.access.server.database.writeBatch([
      { sql: `UPDATE component SET groupId = NULL WHERE id = 'component004'`, values: [] },
    ]);
    const before = await readAll();

    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 1 });

    expect(await readAll()).toEqual(before);
    expect(await read('SELECT * FROM subscriberComponent')).toEqual([
      { subscriberId: 'dan000000000', componentId: 'component004' },
    ]);
  });

  it('takes no group for all of it when something chosen beside it is not there', async () => {
    const chosen = { components: ['group0000001', 'goneForGood1', 'component003'] };
    await reopenWith({ active: [person('eve000000000', chosen)] });
    await importAll();
    expect(await read('SELECT * FROM subscriberComponent')).toEqual([
      { subscriberId: 'eve000000000', componentId: 'component003' },
    ]);
  });

  it('nor when that one was moved here before it went there', async () => {
    const chosen = { components: ['group0000001', 'component004'] };
    await reopenWith({ active: [person('dan000000000', chosen)] });
    const only = [{ subscriberId: 'dan000000000', componentId: 'component004' }];
    await importAll();
    expect(await read('SELECT * FROM subscriberComponent')).toEqual(only);
    const { account } = world.statuspage;
    account.components = account.components.filter(({ id }) => id !== 'component004');
    await world.access.server.database.writeBatch([
      { sql: `UPDATE component SET groupId = NULL WHERE id = 'component004'`, values: [] },
    ]);

    await importAll();

    expect(await read('SELECT * FROM subscriberComponent')).toEqual(only);
  });

  it('gives whoever came back there under a new id what they chose then', async () => {
    await reopenWith({ active: [person('bob000000000')] });
    await importAll();
    const again = { email: 'bob000000000@example.com', components: ['component003'] };
    world.statuspage.account.active = [person('bob200000000', again)];

    expect((await importAll()).counts).toMatchObject({ refreshed: 1, known: 0 });

    expect(await listSubscribers()).toMatchObject([{ id: 'bob000000000', isWholePage: 0 }]);
    const only = [{ subscriberId: 'bob000000000', componentId: 'component003' }];
    expect(await read('SELECT * FROM subscriberComponent')).toEqual(only);
    const before = await readAll();
    world.access.clock.advance(60_000);
    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 1 });
    expect(await readAll()).toEqual(before);
    // Whoever chose here meanwhile stays as they are, under any id.
    await run(`UPDATE subscriber SET consentJson = json_set(consentJson, '$.isOwn', json('true'))`);
    world.statuspage.account.active = [
      person('bob300000000', { email: 'bob000000000@example.com' }),
    ];
    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 1 });
    expect(await read('SELECT * FROM subscriberComponent')).toEqual(only);
  });

  it('keeps what somebody chose here, also when they chose it back', async () => {
    await reopenWith({ active: [person('ada000000000'), person('bob000000000')] });
    await importAll();
    await run(`UPDATE subscriber SET consentJson = json_set(consentJson, '$.isOwn', json('true'))`);
    await run(`UPDATE subscriber SET isWholePage = 0 WHERE id = 'ada000000000'`);
    await run(`INSERT INTO subscriberComponent VALUES ('ada000000000', 'component001')`);
    world.statuspage.account.active = [
      person('ada000000000', { components: ['component003'] }),
      person('bob000000000', { components: ['component003'] }),
    ];
    const before = await readAll();

    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 2 });

    expect(await readAll()).toEqual(before);
  });

  it('keeps a choice that somebody makes at the very moment of the writing', async () => {
    await reopenWith({ active: [person('ada000000000')] });
    await importAll();
    world.statuspage.account.active = [person('ada000000000', { components: ['component003'] })];
    const { outsideWrites } = world.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    outsideWrites.write = async (statements): Promise<number[]> => {
      if (statements.some(({ sql }) => sql.startsWith('UPDATE subscriber SET state'))) {
        await write([
          {
            sql: `UPDATE subscriber SET consentJson = json_set(consentJson, '$.isOwn', json('true'))`,
            values: [],
          },
        ]);
      }
      return write(statements);
    };

    expect((await importAll()).counts).toMatchObject({ refreshed: 0, known: 1 });

    expect((await listSubscribers())[0]).toMatchObject({ isWholePage: 1 });
    expect(await read('SELECT * FROM subscriberComponent')).toEqual([]);
  });

  it('brings nobody back who is gone, though no hash is left of them', async () => {
    await reopenWith({ active: [person('ada000000000'), person('bob000000000')] });
    await importAll();
    await run(`DELETE FROM subscriber WHERE id = 'ada000000000'`);
    world.statuspage.account.active = [
      person('ada000000000', { components: ['component001'] }),
      person('bob000000000'),
    ];

    expect((await importAll()).counts).toMatchObject({ left: 1, known: 1, added: 0 });

    expect((await listSubscribers()).map(({ id }) => id)).toEqual(['bob000000000']);
  });

  it('writes nothing on a third run, neither for those who are here nor for those who left', async () => {
    await reopenWith({
      active: createPeople(3, { created_at: createdAt }),
      unsubscribed: [person('ada000000000'), person('bob000000000')],
    });
    await importAll();
    await importAll();
    const { importId } = await world.read();
    const { database } = world.access.server;
    const writeBatch = database.writeBatch.bind(database);
    const written: string[] = [];
    database.writeBatch = (batch): Promise<number[]> => {
      written.push(...batch.map(({ sql }) => sql));
      return writeBatch(batch);
    };

    await world.subscribers.write(importId);

    // The lease keeps other imports away.
    expect(written.filter((sql) => !/\blease\b/.test(sql))).toEqual([]);
  });
});
