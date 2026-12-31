import { setImmediate as nextTurn } from 'node:timers/promises';

import { ChangeActorKind, createStatusModule, type ILease, LeaseName } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CountingRandom } from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import type { IOwnerWords, ISubscriberListImport } from '../interfaces/i-subscriber-list.js';
import type { ISubscriberHostTools } from '../interfaces/i-subscriber-host-tools.js';
import { DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { FakeGuardedFetch } from '../test-support/fake-guarded-fetch.spec-support.js';
import { SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { createStatusImport } from '../status-import.module.js';
import { createPeople } from '../test-support/import-world.spec-support.js';
import { SubscriberChoiceService } from './subscriber-choice.service.js';
import { SubscriberRecordService } from './subscriber-record.service.js';
import { ImportQuestionPartService } from './import-question-part.service.js';
import { MailPauseService } from './mail-pause.service.js';
import { WebCryptoSecretSource } from './web-crypto.secret-source.js';

const hostActor = { kind: ChangeActorKind.host, id: null };
const ada = 'ada@example.com';
const bob = 'bob@example.com';
const cyd = 'cyd@example.com';
const header = 'email,components,confirmed_at,consent_source';
/** What Excel puts before a text. */
const byteOrderMark = String.fromCharCode(0xfeff);
const askedAda = `${ada}: Confirm your status updates about Acme`;

let people: SubscriberWorld;
let queue: DeliveryWorld;
let tools: ISubscriberHostTools;
let isMailOn: boolean;
let random: CountingRandom;

beforeEach(async () => {
  people = await SubscriberWorld.open();
  queue = new DeliveryWorld(people.access);
  isMailOn = true;
  random = new CountingRandom(99);
  const { database, store } = people.access.server;
  tools = people.access.buildServerModule().createSubscriberTools(store);
  await database.writeBatch([
    {
      sql: `INSERT INTO member (id, name, email, role, createdAt) VALUES
        ('owner1', 'Ann', 'ann@example.com', 'owner', 0), ('editor1', 'Ben', 'ben@example.com', 'editor', 0)`,
      values: [],
    },
  ]);
});

afterEach(() => people.close());

/** Imports a file. */
function importBytes(
  bytes: Uint8Array,
  ownerWords: IOwnerWords | null = null,
  isDryRun = false,
): Promise<ISubscriberListImport> {
  return tools.imports.import(hostActor, { bytes, ownerWords, isDryRun });
}

/** Imports lines of text. */
function importLines(
  lines: readonly string[],
  ownerWords: IOwnerWords | null = null,
  isDryRun = false,
): Promise<ISubscriberListImport> {
  return importBytes(new TextEncoder().encode(lines.join('\n')), ownerWords, isDryRun);
}

/** @returns what asks people, as the server has it. */
function buildQuestions(): ImportQuestionPartService {
  const { clock, server } = people.access;
  return new ImportQuestionPartService({
    ...{ store: server.store, files: null, clock, random },
    sendSwitch: { isOn: () => Promise.resolve(isMailOn) },
    pauses: new MailPauseService(server.store.reader, clock),
  });
}

/** Lets a server work for some minutes: it asks people, and sends what waits. */
async function work(minutes = 3): Promise<void> {
  const questions = buildQuestions();
  const sender = queue.buildSender(undefined, {
    sendSwitch: { isOn: () => Promise.resolve(isMailOn) },
  });
  for (let minute = 0; minute < minutes; minute += 1) {
    await questions.run();
    await sender.run();
    people.access.clock.advance(60_000);
  }
}

/** Imports a Statuspage account of which all that is read is that somebody has left it. */
async function leaveStatuspage(email: string): Promise<void> {
  const { clock, server } = people.access;
  const { staging, subscribers } = createStatusImport(server.store, {
    ...{ clock, random, secretSource: new WebCryptoSecretSource() },
    httpRequester: { send: () => Promise.reject(new Error('Nothing is asked here.')) },
    guardedFetch: new FakeGuardedFetch(),
    publishTarget: people.access.publishTarget,
    contents: createStatusModule(people.access.parts).createContentServices(server.store),
    reportFailure: (line) => void people.logLines.push(line),
  });
  const importId = await staging.open('page', ImportSource.statuspage);
  await staging.save(
    importId,
    createPeople(1, { email }).map((document) => ({
      ...{ kind: ImportItemKind.unsubscribed, externalId: document.id, document },
      state: ImportItemState.read,
    })),
  );
  await subscribers.write(importId);
}

/** @returns to whom something was sent, and what it was about. */
function listSent(): string[] {
  return queue.provider.mails.map(({ subject, to }) => `${to}: ${subject}`);
}

/** @returns everything an import can write. */
async function readAll(): Promise<object[][]> {
  const tables = ['subscriber', 'subscriberComponent', 'suppression', 'notice', 'delivery'];
  const all: object[][] = [];
  for (const table of [...tables, 'importedRow', 'change', 'lease']) {
    all.push(await people.read(`SELECT * FROM ${table} ORDER BY 1, 2`));
  }
  return all;
}

describe('SubscriberListImportService (F50, task 1806)', () => {
  it('asks a CSV row without proof once and sends it nothing else', async () => {
    const list = [header, `${ada},,,`, `${bob},Webhooks,2025-05-01,The form on our site`];
    const { counts } = await importLines(list);
    expect(counts).toMatchObject({ added: 1, asked: 1 });
    // The import itself sends nothing.
    expect(await people.read('SELECT 1 FROM notice')).toEqual([]);
    await work();
    expect(listSent()).toEqual([askedAda]);

    // An incident goes to whoever agreed, and not to whoever has not answered.
    await queue.run(
      `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt)
        VALUES ('outage', 'page', 'incident', 'investigating', 'Payments fail', 'major', 'person', 0, 0, 0)`,
      'UPDATE subscriber SET isWholePage = 1',
    );
    await queue.addUpdate('first');
    await work();
    expect(listSent()).toHaveLength(2);
    expect(listSent()[1]).toMatch(/^bob@/);

    // Not by the same list again either, before or after they were forgotten.
    expect((await importLines(list)).counts).toMatchObject({ known: 2, asked: 0 });
    await people.write(`DELETE FROM subscriber WHERE address = '${ada}'`);
    expect((await importLines(list)).counts).toMatchObject({ known: 1, askedBefore: 1, asked: 0 });
    await work();
    expect(listSent()).toHaveLength(2);
  });

  it('makes somebody who was asked a subscriber by their own yes', async () => {
    await importLines([header, `${ada},Webhooks,,`]);
    await work();
    const { linkToken } = await people.readSubscriber();
    expect((await people.confirm(linkToken)).status).toBe(200);

    const subscriber = await people.readSubscriber();
    expect(subscriber).toMatchObject({ state: 'active', isWholePage: 0 });
    expect(subscriber.consentJson).toContain(
      'A list that the team imported, confirmed by the link in the email',
    );
    await work();
    expect(listSent()).toEqual([askedAda]);
    expect(await people.read('SELECT kind FROM importedRow')).toEqual([{ kind: 'askedQuestion' }]);
  });

  it('waits with the question until mail goes out, and asks anew what expired unsent', async () => {
    isMailOn = false;
    await importLines([header, `${ada},,,`]);
    await work(5);
    expect(await people.read('SELECT 1 FROM notice')).toEqual([]);

    isMailOn = true;
    await buildQuestions().run();
    // The provider takes nothing for longer than a mail is worth sending.
    await people.write("UPDATE delivery SET state = 'expired'");
    people.access.clock.advance(5 * 3_600_000);
    await work();
    expect(listSent()).toEqual([askedAda]);
    // They have seven days from the mail that reached them.
    const { createdAt } = await people.readSubscriber();
    expect(people.access.clock.now().getTime() - createdAt).toBe(3 * 60_000);
  });

  it('asks a few at a time, so that no news waits behind thousands', async () => {
    const many = Array.from({ length: 250 }, (_one, place) => `p${String(place)}@example.com,,,`);
    await importLines([header, ...many]);
    const questions = buildQuestions();
    await questions.run();
    await questions.run();
    expect(await people.read('SELECT 1 FROM delivery')).toHaveLength(100);
    await work(4);
    expect(listSent()).toHaveLength(250);
    expect(new Set(listSent()).size).toBe(250);
  });

  it('asks nobody who has left Statuspage since they came by a list', async () => {
    const list = [header, `${ada},,,`, `${bob},,,`, `${cyd},,,`];
    await importLines(list);
    await buildQuestions().run();
    // Bob's question is in the queue already, and has not gone.
    await leaveStatuspage(bob);
    await work();
    expect(listSent().map((line) => line.split(':')[0])).toEqual([ada, cyd]);
    expect((await people.listSubscribers()).map(({ address }) => address)).toEqual([ada, cyd]);
  });

  it('takes out whoever left Statuspage, whichever import came first, but not who confirmed here', async () => {
    const list = [header, `${ada},,2025-05-01,Our old list`, `${bob},,2025-05-01,Our old list`];
    await importLines(list);
    await people.subscribe(cyd);
    // A list brought Bob too, and he has changed his choice here since, by the link in an email.
    const { clock, server } = people.access;
    const choices = new SubscriberChoiceService(server.store.reader);
    const records = new SubscriberRecordService(server.store, clock, 'https://a.example', choices);
    const token = (await people.listSubscribers()).find(
      ({ address }) => address === bob,
    )?.linkToken;
    const record = await records.find(token ?? '');
    if (record === null) throw new Error('Bob is not here.');
    await records.change(token ?? '', record, { isWholePage: true, componentIds: [] });
    for (const address of [ada, bob, cyd]) await leaveStatuspage(address);
    const listThenLeave = (await people.listSubscribers()).map(({ address }) => address).sort();
    expect(listThenLeave).toEqual([bob, cyd]);
    expect((await importLines(list)).counts).toMatchObject({ added: 0, left: 1, known: 1 });

    // The other way round, for somebody nobody knows yet.
    const dan = 'dan@example.com';
    await leaveStatuspage(dan);
    const late = await importLines([header, `${dan},,2025-05-01,Our old list`]);
    expect(late.counts).toMatchObject({ added: 0, left: 1 });
    expect(await people.read('SELECT addressHash FROM suppression')).toHaveLength(2);
  });

  it('keeps nobody who left by the words of a file', async () => {
    const sources = [
      'The form on https://status.example.com, confirmed by the link in the email',
      'The page to change the status updates from https://a.example, opened by the link in an email',
    ];
    await importLines([
      `${header},isOwn`,
      ...[ada, bob].map((one, place) => `${one},,2025-05-01,"${sources[place] ?? ''}",true`),
    ]);
    // Cyd did confirm here, and the file of the export still brings nobody back who left.
    await people.subscribe(cyd);
    const file = await tools.exports.exportCsv(hostActor);
    await people.write(`DELETE FROM subscriber WHERE address = '${cyd}'`);
    await importLines([file]);
    for (const address of [ada, bob, cyd]) await leaveStatuspage(address);
    expect(await people.listSubscribers()).toEqual([]);
  });

  it('asks nobody about a component that is archived, and says so', async () => {
    const list = [header, `${ada},Old reports,,`, `${bob},Old reports; Webhooks,,`];
    expect((await importLines(list)).counts).toMatchObject({ nothingToAsk: 1, asked: 1 });
    expect((await people.listSubscribers()).map(({ address }) => address)).toEqual([bob]);
  });

  it('asks nobody whose hash is there, whoever put it there and when', async () => {
    await importLines([header, `${ada},,,`, `${bob},,,`]);
    const leave = async (address: string): Promise<void> =>
      people.write(
        `INSERT INTO suppression (addressHash, at, reason) VALUES ('${await people.hash(address)}', 1, 'left')`,
      );
    await leave(ada);
    // Bob leaves between the look and the writing.
    const { outsideWrites } = people.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    outsideWrites.write = async (statements): Promise<number[]> => {
      if (statements.some(({ sql }) => sql.includes('INTO notice'))) {
        outsideWrites.write = write;
        await leave(bob);
      }
      return write(statements);
    };
    await work();
    expect(listSent()).toEqual([]);
    expect(await people.read('SELECT 1 FROM notice')).toEqual([]);
  });

  it('asks nobody about a choice that is gone', async () => {
    await importLines([header, `${ada},Webhooks,,`, `${bob},Payments API,,`]);
    await people.access.server.database.writeBatch([
      { sql: "UPDATE component SET archivedAt = 1 WHERE id = 'webhooks0001'", values: [] },
    ]);
    await work();
    expect(listSent()).toEqual([`${bob}: Confirm your status updates about Acme`]);
  });

  it('keeps a choice that is gone from becoming the whole page, by the export and the import', async () => {
    await people.subscribe(ada, ['webhooks0001']);
    await people.subscribe(bob);
    await people.write('DELETE FROM subscriberComponent');
    const file = await tools.exports.exportCsv(hostActor);
    await people.write('DELETE FROM subscriber');
    const { choiceGoneCount } = await importLines([file]);

    const rows = await people.listSubscribers();
    expect(rows.map(({ address, isWholePage }) => [address, isWholePage])).toEqual([
      ...[
        [ada, 0],
        [bob, 1],
      ],
    ]);
    expect(choiceGoneCount).toBe(1);
  });

  it('takes the word of whole_page, and guesses nothing without it', async () => {
    const proof = '2025-05-01,The form';
    const { problems } = await importLines([
      `${header},whole_page`,
      `${ada},,${proof},no`,
      `${bob},,${proof},yes`,
      `${cyd},,${proof},perhaps`,
      `dan@example.com,,${proof},`,
    ]);
    expect((await people.listSubscribers()).map((one) => [one.address, one.isWholePage])).toEqual([
      ...[
        [ada, 0],
        [bob, 1],
      ],
    ]);
    expect(problems.map(({ line }) => line)).toEqual([4, 5]);

    await people.write('DELETE FROM subscriber');
    const others = await importLines([header, `${ada},;,${proof}`, `${bob},,${proof}`]);
    expect(others.problems.map(({ line }) => line)).toEqual([2]);
    expect(await people.readSubscriber()).toMatchObject({ address: bob, isWholePage: 1 });
  });
});

describe('SubscriberListImportService beside others (F50, task 1806)', () => {
  it('lets one import write at a time, and logs it once', async () => {
    const list = [header, `${ada},,2025-05-01,The form`];
    const both = await Promise.allSettled([importLines(list), importLines(list)]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await people.read('SELECT 1 FROM change')).toHaveLength(1);

    // A second one that waited for the first has nothing to write, and says so.
    await importLines(list);
    expect(await people.read('SELECT 1 FROM change')).toHaveLength(1);

    await people.access.server.store.leases.take(LeaseName.import);
    await expect(importLines([header, `${bob},,2025-05-01,The form`])).rejects.toMatchObject({
      code: 'importUnderWay',
    });
    expect(await people.listSubscribers()).toHaveLength(1);
  });

  it('looks again once it may write: another import may have been first', async () => {
    const list = [header, `${ada},,2025-05-01,The form`];
    const { leases } = people.access.server.store;
    const take = leases.take.bind(leases);
    leases.take = async (name): Promise<ILease | null> => {
      leases.take = take;
      await importLines(list);
      return take(name);
    };
    expect((await importLines(list)).counts).toMatchObject({ known: 1, added: 0 });
    expect(await people.read('SELECT 1 FROM change')).toHaveLength(1);
  });

  it('stops when another import has taken its lease', async () => {
    const { outsideWrites } = people.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    outsideWrites.write = async (statements): Promise<number[]> => {
      const counts = await write(statements);
      if (statements.length > 50) {
        await write([{ sql: "UPDATE lease SET holder = 'another'", values: [] }]);
      }
      return counts;
    };
    const many = Array.from(
      { length: 150 },
      (_one, place) => `p${String(place)}@example.com,,2025-05-01,The form`,
    );
    await expect(importLines([header, ...many])).rejects.toMatchObject({ code: 'importUnderWay' });
    expect(await people.listSubscribers()).toHaveLength(100);
    expect(await people.read('SELECT holder FROM lease')).toEqual([{ holder: 'another' }]);
  });

  it('goes on answering readers while thousands come over', async () => {
    const { outsideWrites } = people.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    let writtenSinceAnswer = 0;
    outsideWrites.write = (statements): Promise<number[]> => {
      writtenSinceAnswer += statements.length;
      return write(statements);
    };
    const many = Array.from(
      { length: 3_000 },
      (_one, place) => `p${String(place)}@example.com,Webhooks,2025-05-01,The form`,
    );
    const importing = importLines([header, ...many]);
    const progress = { isOver: false };
    void importing.finally(() => {
      progress.isOver = true;
    });
    // One reader after the other opens a page of the same server, and waits for it.
    const waits: number[] = [];
    while (!progress.isOver) {
      writtenSinceAnswer = 0;
      const answer = await people.send({ path: '/healthz' });
      await answer.text();
      await nextTurn();
      waits.push(writtenSinceAnswer);
    }

    expect((await importing).counts.added).toBe(3_000);
    // Nobody waits for more than a few hundred people, whatever the length of the list.
    expect(waits.length).toBeGreaterThan(15);
    expect(Math.max(...waits)).toBeLessThanOrEqual(600);
  });

  it('keeps the words of the owner as the proof for a whole file', async () => {
    const ownerWords = {
      ...{ email: 'Ann@example.com', text: 'Staff list, told on joining' },
      confirmedOn: '2025-04-01',
    };
    const list = [
      `${header},state`,
      `${ada},,,,`,
      `${bob},,2025-05-01,The form on our site,`,
      `${cyd},,,,unconfirmed`,
    ];
    await importLines(list, ownerWords);

    const rows = new Map((await people.listSubscribers()).map((row) => [row.address, row]));
    const ownersDay = Date.parse('2025-04-01');
    expect(rows.get(ada)).toMatchObject({ state: 'active', confirmedAt: ownersDay });
    expect(JSON.parse(rows.get(ada)?.consentJson ?? '')).toEqual({
      at: ownersDay,
      text: 'Staff list, told on joining',
      source: 'For the whole list, by the owner owner1',
    });
    // A row's own proof is worth more, and nobody speaks for somebody of whom the list says they never confirmed.
    expect(rows.get(bob)?.consentJson).toContain('The form on our site');
    expect(rows.get(cyd)).toMatchObject({ state: 'unconfirmed', confirmedAt: null });

    for (const wrong of [
      { email: 'ben@example.com' },
      { text: ' ' },
      { confirmedOn: '01/04/2025' },
      { confirmedOn: '2999-01-01' },
    ]) {
      await expect(importLines(list, { ...ownerWords, ...wrong })).rejects.toMatchObject({
        code: 'subscriberListRefused',
      });
    }
  });

  it('names the line of a bad row and takes the rest', async () => {
    const proof = '2025-05-01,The form';
    const { counts, problems, problemCount } = await importLines([
      `${header},channel,other_address,state,note`,
      `${ada},,${proof},,,,"two`,
      'lines"',
      `no address,,${proof}`,
      'eve@example.com,,05/01/2025,The form',
      `fay@example.com,Reports nobody has,${proof}`,
      '',
      'gil@example.com,,2999-01-01,The form',
      `,,${proof},sms,,`,
      ',,,,webhook,https://hooks.example.com/a,',
      'hal@example.com,,2025-02-30,The form',
      `ivy@example.com,,${proof},,,left`,
      'jon@example.com,,,,,,quarantined',
      `kim@example.com,,${proof},,,,,too,many`,
      `${bob},,${proof}`,
    ]);

    expect(counts).toMatchObject({ added: 2, asked: 0 });
    expect((await people.listSubscribers()).map(({ address }) => address)).toEqual([ada, bob]);
    expect(problems.map(({ line }) => line)).toEqual([4, 5, 6, 8, 9, 10, 11, 12, 13, 14]);
    expect(problemCount).toBe(10);
    expect(problems[1]?.text).toBe(
      'The date in "confirmed_at" cannot be read for sure. Write it like 2024-05-01.',
    );
    expect(problems[2]?.text).toBe('It names a component that is not on this page.');
    expect(JSON.stringify(problems)).not.toMatch(/@|hooks/);
  });

  it('takes our own export back as it was, also what a spreadsheet would run', async () => {
    await people.subscribe('+ada@example.com', ['webhooks0001', 'paymentsapi1']);
    await people.subscribe("'+ada@example.com");
    await people.subscribe(bob);
    await people.signUp(cyd);
    await people.write(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt,
          confirmedAt, consentJson)
        VALUES ('sms1', 'page', 'sms', '+442079460000', '${await people.hash('+442079460000')}', 'held', 1, 'sms1', 5, 5,
          '{"at":5,"text":"Yes","source":"There"}')`,
    );
    await people.write(
      `UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5 WHERE address = '${bob}'`,
    );
    await people.access.server.database.writeBatch([
      { sql: "UPDATE component SET name = '=A; B' WHERE id = 'webhooks0001'", values: [] },
    ]);
    const file = await tools.exports.exportCsv(hostActor);
    expect((await importLines([file])).counts).toMatchObject({ known: 5, added: 0 });
    // Whoever has not confirmed starts anew.
    const kept = `SELECT address, channel, state, isWholePage, confirmedAt,
        CASE WHEN confirmedAt IS NULL THEN '' ELSE json_remove(consentJson, '$.isOwn') END AS proof,
        (SELECT group_concat(componentId) FROM (SELECT componentId FROM subscriberComponent
          WHERE subscriberId = subscriber.id ORDER BY 1)) AS chosen
      FROM subscriber ORDER BY address`;
    const before = await people.read(kept);
    await people.write('DELETE FROM subscriber');

    const { counts, ignoredColumns } = await importLines([file]);
    expect(counts).toMatchObject({ added: 2, setAside: 1, held: 1, asked: 1 });
    expect(ignoredColumns).toEqual([]);
    expect(await people.read(kept)).toEqual(before);
  });

  it('never brings back whoever left, and changes nothing the second time', async () => {
    await people.leave(await people.subscribe(ada));
    const list = [
      ...[header, 'ADA@example.com,,2025-05-01,The form', `${ada},,,`],
      `${bob},,2025-05-01,The form`,
    ];
    expect((await importLines(list)).counts).toMatchObject({ added: 1, left: 1, repeated: 1 });
    expect((await people.listSubscribers()).map(({ address }) => address)).toEqual([bob]);

    // Nor by an owner who speaks for the whole list.
    const before = await readAll();
    people.access.clock.advance(60_000);
    const words = { email: 'ann@example.com', text: 'Staff', confirmedOn: '2025-04-01' };
    expect((await importLines(list, words)).counts).toMatchObject({ added: 0, left: 1, known: 1 });
    expect(await readAll()).toEqual(before);
  });

  it('confirms by a list with proof whom an earlier one was going to ask', async () => {
    await importLines([header, `${ada},,,`]);
    // Twice in one list, once without: whoever has a proof is not asked.
    await importLines([header, `${ada},,,`, `${ada},Webhooks,2025-05-01,The form`]);
    expect(await people.readSubscriber()).toMatchObject({
      ...{ state: 'active', isWholePage: 0, confirmedAt: Date.parse('2025-05-01') },
    });
    expect(await people.read('SELECT componentId FROM subscriberComponent')).toHaveLength(1);
    await work();
    expect(listSent()).toEqual([]);
  });

  it('says beforehand what it will do, and writes nothing', async () => {
    const list = [
      ...[`${header},phone number`, `${ada},,,`, `${bob},,2025-05-01,The form`, 'nobody,,,'],
    ];
    const before = await readAll();
    const said = await importLines(list, null, true);
    expect(said).toMatchObject({
      ...{ isRecorded: false, problemCount: 1, ignoredColumns: ['phone number'] },
    });
    expect(await readAll()).toEqual(before);

    expect(await importLines(list)).toEqual({ ...said, isRecorded: true });
    expect(await people.read('SELECT actorKind, action FROM change')).toEqual([
      { actorKind: 'host', action: 'import' },
    ]);
  });

  it('reads what Excel writes: semicolons, tabs, UTF-16, marks, line breaks and empty rows', async () => {
    const rows = [
      ['Email', 'Components', 'Confirmed_At', 'Consent_Source'],
      [ada, 'Webhooks', '2025-05-01 10:00', '"Form;\r\nfooter ""A"""'],
      ['', '', '', ''],
    ];
    const text = (separator: string): string =>
      `${rows.map((cells) => cells.join(separator)).join('\r\n')}\r\n`;
    const files: ReadonlyArray<readonly [string, Buffer]> = [
      ['semicolons with a mark', Buffer.from(`${byteOrderMark}${text(';')}`)],
      ['told by sep=', Buffer.from(`sep=;\r\n${text(';')}`)],
      ['tabs in UTF-16', Buffer.from(`${byteOrderMark}${text('\t')}`, 'utf16le')],
      ['UTF-16 without a mark', Buffer.from(text(';'), 'utf16le')],
      [
        'UTF-16, the other way round',
        Buffer.from(`${byteOrderMark}${text(',')}`, 'utf16le').swap16(),
      ],
    ];
    for (const [name, bytes] of files) {
      const { counts, problems } = await importBytes(new Uint8Array(bytes));
      expect(problems, name).toEqual([]);
      expect(counts.added, name).toBe(1);
      const { confirmedAt, consentJson, isWholePage } = await people.readSubscriber();
      expect([confirmedAt, isWholePage], name).toEqual([Date.parse('2025-05-01T10:00Z'), 0]);
      expect(JSON.parse(consentJson), name).toMatchObject({ source: 'Form;\r\nfooter "A"' });
      await people.write('DELETE FROM subscriber');
    }
  });

  it('refuses a file that it cannot read, with what to do', async () => {
    const files: ReadonlyArray<readonly [Buffer, RegExp]> = [
      [Buffer.from([0x50, 0x4b, 3, 4]), /Excel workbook.*CSV UTF-8/],
      [Buffer.from('email\ncafé@example.com', 'latin1'), /CSV UTF-8/],
      [Buffer.from(''), /empty/],
      [Buffer.from(`${ada},,`), /must name the columns/],
      [Buffer.from('email,email\n'), /"email" more than once/],
      [
        Buffer.from(`${header}\n${ada},,2025-05-01,The form\n${bob},"Web\n`),
        /In line 3 .*never ends/,
      ],
    ];
    for (const [file, sentence] of files) {
      const refusal: unknown = await importBytes(new Uint8Array(file)).catch(
        (error: unknown) => error,
      );
      expect(refusal).toMatchObject({ code: 'subscriberListRefused' });
      expect(String(refusal)).toMatch(sentence);
      expect(String(refusal)).not.toContain('@');
    }
    expect(await people.listSubscribers()).toEqual([]);
  });
});
