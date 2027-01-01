import type { IStatusStatement } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { MissingDoubt } from '../enums/missing-doubt.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import {
  findLine,
  instatusPageId,
  InstatusPeopleWorld,
  instatusPerson as person,
  type IPeopleAnswer,
  listPeople,
  roleRefusal,
} from '../test-support/instatus-people-world.spec-support.js';
import { SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';
import { LeaveRecordService } from './leave-record.service.js';

const { ask, keep } = OldSubscriberChoice;

/** The first page of the list itself, and not the question whether it may be read. */
const firstPage = 'per_page=100&page=1';

let world: InstatusPeopleWorld;

beforeEach(async () => {
  world = await InstatusPeopleWorld.open();
});
afterEach(() => world.close());

/** Runs something when the first page of the list is asked for the second time. */
function onSecondReading(run: () => void): void {
  let count = 0;
  world.answerFirst = (path): null => {
    if (path.endsWith(firstPage)) count += 1;
    if (count === 2) run();
    return null;
  };
}

describe('ImportMissingService (F50, task 1909)', () => {
  it('takes out who is missing on a second run', async () => {
    world.people = [person('ada'), person('bob'), person('cyd')];
    await world.importPeople(keep);
    world.people = [person('ada'), person('cyd')];
    const { importId, report } = await world.preview();
    expect(findLine(report, ImportSubject.peopleWhoLeft)).toMatchObject({
      ...{ count: 1, outcome: ImportOutcome.carried, title: '1 person who left' },
    });
    expect(await world.listNames()).toEqual(['ada', 'bob', 'cyd']);

    expect(await world.importer.subscribers.write(importId)).toMatchObject({ takenOutCount: 1 });
    expect(await world.listNames()).toEqual(['ada', 'cyd']);
    expect(await world.query('SELECT addressHash, reason FROM suppression')).toEqual([
      { addressHash: await world.hash('bob'), reason: 'left' },
    ]);
    expect(JSON.stringify(await world.readAll())).not.toContain('bob@');
  });

  it('takes out who was still to be asked, so that no mail asks them', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(ask);
    world.people = [person('ada')];
    expect(await world.importPeople(ask)).toMatchObject({ takenOutCount: 1 });
    expect(await world.listNames()).toEqual(['ada']);
    expect(await world.query('SELECT addressHash FROM suppression')).toEqual([
      { addressHash: await world.hash('bob') },
    ]);
  });

  it('keeps who confirmed here, came by a list or from Statuspage', async () => {
    world.people = ['ada', 'bob', 'cyd', 'dan', 'eli'].map((name) => person(name));
    await world.importPeople(keep);
    await world.makeOwn('ada');
    await world.subscribers.subscribe('signed@example.com');
    for (const [name, source] of Object.entries({
      bob: 'A list',
      cyd: 'Imported from Statuspage',
    })) {
      await world.write(
        `UPDATE subscriber SET consentJson = json_object('at', 1, 'text', 'x', 'source', '${source}') WHERE address = '${name}@example.com'`,
      );
    }
    world.people = [person('eli')];
    expect(await world.importPeople()).toMatchObject({ takenOutCount: 1 });
    const addresses = (await world.listSubscribers()).map(({ address }) => address).sort();
    expect(addresses).toEqual(
      ['ada', 'bob', 'cyd', 'eli', 'signed'].map((name) => `${name}@example.com`),
    );
  });

  it('keeps who confirms here at the very moment of the writing', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    world.people = [person('ada')];
    const { importId } = await world.read();
    const { outsideWrites } = world.access.server.store;
    const write = outsideWrites.write.bind(outsideWrites);
    let isConfirmed = false;
    outsideWrites.write = async (statements): Promise<number[]> => {
      if (statements.some(({ sql }) => sql.startsWith('DELETE FROM subscriber '))) {
        outsideWrites.write = write;
        await world.makeOwn('bob');
        isConfirmed = true;
      }
      return write(statements);
    };
    await world.importer.subscribers.write(importId);
    expect(isConfirmed).toBe(true);
    expect(await world.listNames()).toEqual(['ada', 'bob']);
    expect(await world.query('SELECT 1 FROM suppression')).toEqual([]);
  });

  it('does not take somebody for missing who came back under a new id', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    world.people = [person('ada'), person('bob2', { email: 'Bob@example.com' })];
    expect(await world.importPeople()).toMatchObject({ takenOutCount: 0, doubt: null });
    expect(await world.listNames()).toEqual(['ada', 'bob']);
  });

  it('reads the list again before it takes anybody for missing', async () => {
    world.people = listPeople(150);
    await world.importPeople(keep);
    world.paths.length = 0;
    // One of the first page leaves while it is read, so the first of the second page moves up and is in no answer.
    world.answerFirst = (path): null => {
      if (path.endsWith('per_page=100&page=2') && world.people.length === 150) world.people.shift();
      return null;
    };
    const { importId } = await world.read();
    expect(world.paths.filter((path) => path.endsWith(firstPage))).toHaveLength(2);
    // Whoever left was still in the first reading, and who was skipped in it is in the second.
    expect(await world.importer.subscribers.write(importId)).toMatchObject({ takenOutCount: 0 });
    expect(await world.listNames()).toHaveLength(150);

    expect(await world.importPeople()).toMatchObject({ takenOutCount: 1, doubt: null });
    expect(await world.listNames()).not.toContain('p000000');
  });

  it('reads the list once when nobody is missing', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    world.paths.length = 0;
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    expect(world.paths.filter((path) => path.endsWith(firstPage))).toHaveLength(1);
  });

  it('does not bring somebody who left between the two readings, and takes nobody out then', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    world.people = [person('ada'), person('new')];
    onSecondReading(() => {
      world.people = [person('ada')];
    });
    expect(await world.importPeople(ask)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.unsteady, missingCount: 1 } },
    });
    expect(await world.listNames()).toEqual(['ada', 'bob']);
  });

  it('takes nobody out when the order changes while the list is read, and says so', async () => {
    world.people = listPeople(250);
    await world.importPeople(keep);
    const { people } = world;
    // Ten of the first page and ten of the second change places after the first page, in both readings alike.
    const swapped = [
      ...[...people.slice(0, 90), ...people.slice(100, 110)],
      ...[...people.slice(90, 100), ...people.slice(110)],
    ];
    world.answerFirst = (path): null => {
      world.people = path.endsWith('per_page=100&page=2') ? swapped : people;
      return null;
    };
    const { importId, report } = await world.preview();
    const line = findLine(report, ImportSubject.keptLeavers);
    expect(line?.text).toContain('Nobody is taken out');
    expect(await world.importer.subscribers.write(importId)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.unsteady, missingCount: 10 } },
    });
    expect(await world.listNames()).toHaveLength(250);
    expect(await world.query('SELECT 1 FROM suppression')).toEqual([]);
  });

  it('takes out who left while others sign up during the reading', async () => {
    world.people = listPeople(350);
    await world.importPeople(keep);
    world.people = world.people.filter(({ id }) => id !== 'p000200');
    let count = 0;
    world.answerFirst = (path): null => {
      // Each stands at the top, so everybody moves down by one, and the last of a page is on the next one again.
      if (/per_page=100&page=[23]$/.test(path)) {
        count += 1;
        world.people = [person(`new${String(count)}`), ...world.people];
      }
      return null;
    };

    expect(await world.importPeople(keep)).toMatchObject({ takenOutCount: 1, doubt: null });

    expect(count).toBe(4);
    const names = await world.listNames();
    expect(names).toHaveLength(351);
    expect(names).not.toContain('p000200');
  });

  it('takes out an address that was removed there', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    world.people = [person('ada'), person('bob', { email: null })];
    expect(await world.importPeople()).toMatchObject({ takenOutCount: 1, doubt: null });
    expect(await world.listNames()).toEqual(['ada']);
    expect(await world.query('SELECT addressHash FROM suppression')).toEqual([
      { addressHash: await world.hash('bob') },
    ]);
  });

  it('takes out an address that was changed there, and asks about the new one as about anybody new', async () => {
    world.people = ['ada', 'bob', 'own'].map((name) => person(name));
    await world.importPeople(keep);
    await world.makeOwn('own');
    world.people = [
      person('ada'),
      person('bob', { email: 'bob.new@example.com' }),
      person('own', { email: 'own.new@example.com' }),
    ];
    const { importId, report } = await world.preview();
    expect(report.question?.count).toBe(2);
    expect(findLine(report, ImportSubject.peopleWhoLeft)?.count).toBe(1);
    expect(findLine(report, ImportSubject.peopleWhoLeftHere)).toBeUndefined();

    await world.importer.choices.save(importId, ask);
    expect(await world.importer.subscribers.write(importId)).toMatchObject({
      ...{ takenOutCount: 1, counts: { asked: 2, left: 0 } },
    });
    const states = (await world.listSubscribers()).map(({ address, state }) => [address, state]);
    expect(states).toEqual([
      ['ada@example.com', 'active'],
      ['bob.new@example.com', 'unconfirmed'],
      ['own.new@example.com', 'unconfirmed'],
      ['own@example.com', 'active'],
    ]);
    const before = await world.readAll();
    await world.importPeople();
    expect(await world.readAll()).toEqual(before);
  });

  it('takes nobody out for an empty or a refused list', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);

    world.people = [];
    const empty = await world.preview();
    expect(findLine(empty.report, ImportSubject.keptLeavers)?.text).toContain('empty list');
    expect(await world.importer.subscribers.write(empty.importId)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.empty } },
    });

    const refused = { takenOutCount: 0, doubt: { reason: MissingDoubt.refused } };
    world.answerFirst = (): IPeopleAnswer => roleRefusal;
    expect(await world.importPeople()).toMatchObject(refused);

    // The role changes while the list is read a second time.
    world.people = [person('ada')];
    let count = 0;
    world.answerFirst = (path): IPeopleAnswer | null => {
      if (path.endsWith(firstPage)) count += 1;
      return count === 2 ? roleRefusal : null;
    };
    expect(await world.importPeople()).toMatchObject(refused);
    expect(count).toBe(2);
    expect(await world.listNames()).toEqual(['ada', 'bob']);
    expect(await world.query('SELECT 1 FROM suppression')).toEqual([]);
  });

  it('takes nobody out for another page, nor for a reading that stopped', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);

    world.pageId = 'cm0anotherpage00000000000';
    world.people = [person('cyd')];
    const other = await world.preview();
    expect(findLine(other.report, ImportSubject.keptLeavers)?.text).toContain('another page');
    await world.importer.choices.save(other.importId, keep);
    expect(await world.importer.subscribers.write(other.importId)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.otherPage } },
    });

    world.pageId = instatusPageId;
    world.people = [person('ada')];
    const stop = new AbortController();
    world.answerFirst = (path): null => {
      if (path.endsWith('per_page=100&page=2')) stop.abort();
      return null;
    };
    const { importId, isComplete } = await world.read(stop.signal);
    expect(isComplete).toBe(false);
    expect(await world.importer.previews.createReport(importId)).toBeNull();
    expect(await world.importer.subscribers.write(importId)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.unfinished } },
    });
    expect(await world.listNames()).toEqual(['ada', 'bob', 'cyd']);
  });

  it('takes nobody out when more are missing than can be believed, and says so', async () => {
    world.people = listPeople(16);
    await world.importPeople(keep);
    world.people = listPeople(11);
    const { importId, report } = await world.preview();
    const line = findLine(report, ImportSubject.keptLeavers);
    expect(line).toMatchObject({ outcome: ImportOutcome.left, code: 'Status/ImportIncomplete' });
    expect(line?.text).toContain('5 of the 16 people');
    expect(line?.text).toContain('nobody is taken out');
    expect(await world.importer.subscribers.write(importId)).toMatchObject({
      ...{ takenOutCount: 0, doubt: { reason: MissingDoubt.tooMany } },
    });

    // A quarter is not more than a quarter.
    world.people = listPeople(12);
    expect(await world.importPeople()).toMatchObject({ takenOutCount: 4, doubt: null });
  });

  it('brings back nobody who left here, also after a restore', async () => {
    await world.close();
    const files = new InMemoryPublishTarget();
    const subscribers = await SubscriberWorld.open(true, files);
    world = await InstatusPeopleWorld.open(subscribers);
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    const [ada] = await world.listSubscribers();
    await subscribers.leave(ada?.linkToken ?? '');
    await subscribers.finishWork();
    expect((await world.importPeople(keep)).counts).toMatchObject({ left: 1, added: 0 });
    expect(await world.listNames()).toEqual(['bob']);

    // An old copy knows nothing of it, and the import comes before the server has read who left.
    for (const table of ['subscriber', 'suppression', 'importedRow']) {
      await world.write(`DELETE FROM ${table}`);
    }
    world.access.clock.advance(86_400_000);
    await world.importPeople(keep);
    expect(await world.listNames()).toEqual(['ada', 'bob']);
    const { clock, server } = world.access;
    await new LeaveRecordService(server.store, files, clock).run();
    expect(await world.listNames()).toEqual(['bob']);
    expect(await world.query('SELECT addressHash FROM suppression')).toEqual([
      { addressHash: await world.hash('ada') },
    ]);
  });

  it('brings nobody back who is gone, though no hash is left of them', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    await world.write("DELETE FROM subscriber WHERE address = 'ada@example.com'");
    for (const choice of [keep, ask]) {
      expect((await world.importPeople(choice)).counts).toMatchObject({ left: 1, known: 1 });
      expect(await world.listNames()).toEqual(['bob']);
    }
  });
});

describe('what people of Instatus chose, run again (F50, task 1909)', () => {
  /** @returns what is chosen here, as `<person> <component>`. */
  async function listChosen(): Promise<string[]> {
    const rows = await world.query<{ line: string }>(
      "SELECT replace(address, '@example.com', ' ') || componentId AS line FROM subscriberComponent JOIN subscriber ON id = subscriberId ORDER BY 1",
    );
    return rows.map(({ line }) => line);
  }

  it('never widens when the team moves a chosen component out of its group here', async () => {
    world.people = [person('ada', { all: false, components: ['group1', 'c-in-1'] })];
    await world.importPeople(keep);
    expect(await listChosen()).toEqual(['ada c-in-1']);
    await world.access.server.database.writeBatch([
      { sql: `UPDATE component SET groupId = NULL WHERE id = 'c-in-1'`, values: [] },
    ]);
    expect((await world.importPeople()).counts).toMatchObject({ refreshed: 0, known: 1 });
    expect(await listChosen()).toEqual(['ada c-in-1']);
  });

  it('leaves the choice of whoever another service brought', async () => {
    world.people = [person('ada', { all: false, components: ['c-one'] })];
    await world.importPeople(keep);
    await world.write(
      "UPDATE subscriber SET consentJson = json_remove(consentJson, '$.importSource')",
    );
    world.people = [person('ada2', { email: 'ada@example.com' }), person('bob')];
    expect((await world.importPeople(keep)).counts).toMatchObject({ refreshed: 0, known: 1 });
    expect(await listChosen()).toEqual(['ada c-one']);
    expect((await world.listSubscribers())[0]).toMatchObject({ isWholePage: 0 });
  });

  it('gives whoever left and came back there what they chose then', async () => {
    world.people = [person('bob')];
    await world.importPeople(keep);
    const again = { email: 'bob@example.com', all: false, components: ['c-one'] };
    world.people = [person('bob2', again)];
    expect((await world.importPeople()).counts).toMatchObject({ refreshed: 1 });
    expect(await listChosen()).toEqual(['bob c-one']);
    expect((await world.listSubscribers())[0]).toMatchObject({ isWholePage: 0, state: 'active' });
  });
});

describe('ImportMissingService with 25,000 people (F50, task 1909)', () => {
  it('finds everybody by an index, and goes through them in pieces', async () => {
    world.people = listPeople(5);
    await world.importPeople(keep);
    world.people = listPeople(4);
    const { database } = world.access.server;
    const statements = new Map<string, IStatusStatement>();
    const read = database.readAll.bind(database);
    const writeBatch = database.writeBatch.bind(database);
    const { importId } = await world.read();
    database.readAll = <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
      statements.set(statement.sql, statement);
      return read<TRow>(statement);
    };
    database.writeBatch = (batch): Promise<number[]> => {
      batch.forEach((statement) => statements.set(statement.sql, statement));
      return writeBatch(batch);
    };
    await world.importer.previews.createReport(importId);
    await world.importer.subscribers.write(importId);

    const readsEverybody =
      /^SCAN (?:subscriber|suppression|importedRow|importItem|notice|delivery)\b|^SEARCH subscriber .*\(pageId=\?(?: AND channel=\?)?\)/;
    const found: string[] = [];
    for (const { sql, values } of statements.values()) {
      const plan = await read<{ detail: string }>({ sql: `EXPLAIN QUERY PLAN ${sql}`, values });
      const scans = plan.filter(({ detail }) => readsEverybody.test(detail));
      found.push(...scans.map(({ detail }) => `${detail}: ${sql}`));
    }
    expect([...statements.keys()].some((sql) => sql.includes('importPageId'))).toBe(true);
    expect(found).toEqual([]);
  });

  it('never keeps the server waiting for long', async () => {
    const count = 25_000;
    world.people = listPeople(count);
    await world.importPeople(keep);
    world.people = world.people.slice(count / 5);
    let longestMs = 0;
    let lastAt = performance.now();
    const beat = setInterval(() => {
      longestMs = Math.max(longestMs, performance.now() - lastAt);
      lastAt = performance.now();
    }, 1);
    const outcome = await world.importPeople();
    clearInterval(beat);
    expect(outcome).toMatchObject({ takenOutCount: count / 5, doubt: null });
    expect(await world.listNames()).toHaveLength(count - count / 5);
    // It was 82 ms on 2026-12-31, and about 100 ms is the aim. A busy machine needs more.
    expect(longestMs).toBeLessThan(1_000);
  }, 1_800_000);
});
