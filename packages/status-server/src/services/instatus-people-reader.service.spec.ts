import type { ISubscriberConsent } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import {
  findLine,
  instatusPageId,
  InstatusPeopleWorld,
  instatusPerson as person,
  type IInstatusPersonRow,
  type IPeopleAnswer,
  roleRefusal,
} from '../test-support/instatus-people-world.spec-support.js';
import { describeImportReport } from './describe-import.function.js';
import { formatDay } from './format-day.function.js';

const { ask, keep } = OldSubscriberChoice;

/** What is said of a list that nobody here can read. */
const unexpectedText =
  'Their list is not as this release expects it, so please report that at github.com/stainlexhq/stainlex/issues, and until then import the people from a CSV file with "stainlex status subscribers import"; what is already here stays.';

let world: InstatusPeopleWorld;

beforeEach(async () => {
  world = await InstatusPeopleWorld.open();
});
afterEach(() => world.close());

/** @returns somebody who chose something. */
function chooser(
  name: string,
  components: ReadonlyArray<string | IJsonObject>,
): IInstatusPersonRow {
  return person(name, { all: false, components });
}

describe('the people of Instatus: who comes over (F50, task 1909)', () => {
  it('asks about everybody whom Instatus calls confirmed', async () => {
    world.people = [person('ada'), person('bob')];
    const { importId, report } = await world.preview();
    expect(report.question).toMatchObject({
      ...{ count: 2, title: '2 people are confirmed at Instatus' },
    });
    expect(report.question?.text).toContain('Instatus does not say who was');
    await expect(world.importer.subscribers.write(importId)).rejects.toMatchObject({
      code: 'importQuestionOpen',
    });
    expect(await world.listSubscribers()).toEqual([]);

    await world.importPeople(keep);
    const rows = await world.listSubscribers();
    expect(rows.map(({ address, state }) => [address, state])).toEqual([
      ['ada@example.com', 'active'],
      ['bob@example.com', 'active'],
    ]);
    const proof = JSON.parse(rows[0]?.consentJson ?? '') as Record<string, string | number>;
    expect(proof).toMatchObject({ importSource: 'instatus', importPageId: instatusPageId });
    expect(proof.text).toMatch(
      /^Marked as confirmed at Instatus on \d+ \w+ \d{4}\. The team chose to keep them\.$/,
    );
    // The day of the reading, since Instatus does not say when they agreed.
    const now = world.access.clock.now().getTime();
    expect(now - Number(proof.at)).toBeLessThan(60_000);
  });

  it('keeps since when somebody is on the list there, and never calls it the day on which they agreed', async () => {
    world.people = [
      person('ada', { createdAt: '2025-05-03T23:30:00.000Z' }),
      person('bob', { createdAt: null }),
      person('cyd', { createdAt: 'yesterday' }),
      // Their clock may be ahead of ours.
      person('dan', { createdAt: '2999-01-01T00:00:00.000Z' }),
    ];
    await world.importPeople(keep);
    const today = formatDay(world.access.clock.now().getTime(), 'UTC');
    const rows = await world.query<{ consentJson: string; confirmedAt: number; createdAt: number }>(
      'SELECT consentJson, confirmedAt, createdAt FROM subscriber ORDER BY address',
    );
    const proofs = rows.map(({ consentJson }) => JSON.parse(consentJson) as ISubscriberConsent);
    expect(proofs.map(({ source }) => source)).toEqual([
      `Imported from Instatus, on the list at Instatus since 3 May 2025, read on ${today}`,
      `Imported from Instatus, read on ${today}`,
      `Imported from Instatus, read on ${today}`,
      `Imported from Instatus, on the list at Instatus since ${today}, read on ${today}`,
    ]);
    expect(rows[0]?.createdAt).toBe(Date.parse('2025-05-03T23:30:00.000Z'));
    expect(proofs.map(({ at }) => at)).toEqual(rows.map(({ confirmedAt }) => confirmedAt));
    for (const { at, text } of proofs) {
      expect(world.access.clock.now().getTime() - at).toBeLessThan(60_000);
      expect(text).not.toContain('2025');
    }
  });

  it('keeps it of whoever is asked first, too', async () => {
    world.people = [person('ada', { createdAt: '2025-05-03T23:30:00.000Z' })];
    await world.importPeople(ask);
    const [row] = await world.listSubscribers();
    expect(row?.state).toBe('unconfirmed');
    expect(row?.consentJson).toContain('on the list at Instatus since 3 May 2025');
  });

  it('asks each once, and mails nobody by itself', async () => {
    world.people = [person('ada')];
    await world.importPeople(ask);
    expect(await world.listSubscribers()).toMatchObject([
      { address: 'ada@example.com', state: 'unconfirmed' },
    ]);
    expect(
      await world.query(
        "SELECT kind, address FROM importedRow JOIN subscriber ON subscriber.id = externalId WHERE kind <> 'subscriber'",
      ),
    ).toEqual([{ kind: 'waitingQuestion', address: 'ada@example.com' }]);
    expect(await world.query('SELECT 1 FROM notice')).toEqual([]);
    expect(world.subscribers.mailer.mails).toEqual([]);

    await world.write("UPDATE importedRow SET kind = 'askedQuestion'");
    await world.write('DELETE FROM subscriber');
    expect((await world.preview()).report.question).toBeNull();
    expect((await world.importPeople(ask)).counts).toMatchObject({ asked: 0, askedBefore: 1 });
  });

  it('reads nobody who has not confirmed', async () => {
    // A list that does not go by what it was asked for.
    world.people = [
      person('ada'),
      person('bob', { confirmed: false }),
      person('cyd', { approved: false }),
    ];
    const { report } = await world.preview();
    expect(world.paths.every((path) => path.includes('status=confirmed'))).toBe(true);
    expect(report.question?.count).toBe(1);
    expect(JSON.stringify(await world.query('SELECT * FROM importItem'))).not.toMatch(/bob|cyd/);
    await world.importPeople(keep);
    expect(await world.listNames()).toEqual(['ada']);
  });

  it('holds who is told by text message or webhook, and sends them nothing', async () => {
    const hook = 'https://hooks.example.com/x';
    world.people = [
      person('ada', { phone: '5417543010' }),
      person('bob', { email: null, phone: '+44 20 7946 0000' }),
      person('cyd', { email: null, webhook: hook, webhookEmail: 'keeper@example.com' }),
      // Such as in Slack: no address is given.
      person('dan', { email: null }),
    ];
    const { counts } = await world.importPeople(keep);
    expect(counts).toMatchObject({ added: 1, held: 3 });
    const rows = await world.listSubscribers();
    expect(rows.map(({ address, state }) => [address, state])).toEqual([
      ['+442079460000', 'held'],
      ['5417543010', 'held'],
      ['ada@example.com', 'active'],
      [hook, 'held'],
    ]);
    expect(await world.query('SELECT 1 FROM notice')).toEqual([]);
  });

  it('gives no wider choice when all chosen components are gone', async () => {
    world.people = [
      chooser('ada', ['stayedThere']),
      chooser('bob', ['c-one', 'stayedThere']),
      chooser('cyd', [{ id: 'c-two', name: 'Two' }]),
      chooser('dan', []),
      person('eli', { all: true, components: ['c-one'] }),
      chooser('fay', ['group1']),
      // Of the group one component was chosen, and just that one is gone.
      chooser('gus', ['group1', 'stayedThere']),
    ];
    const { choiceGoneCount } = await world.importPeople(keep);
    const rows = await world.listSubscribers();
    expect(rows.map(({ isWholePage }) => isWholePage)).toEqual(Array.from(rows, () => 0));
    const chosen = await world.query<{ line: string }>(
      "SELECT replace(address, '@example.com', ' ') || componentId AS line FROM subscriberComponent JOIN subscriber ON id = subscriberId ORDER BY 1",
    );
    expect(chosen.map(({ line }) => line)).toEqual([
      ...['bob c-one', 'cyd c-two', 'eli c-one', 'fay c-in-1', 'fay c-in-2'],
    ]);
    expect(choiceGoneCount).toBe(3);
  });

  it('follows whoever chose something else there and nothing here, without asking again', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    await world.makeOwn('bob');
    world.people = [chooser('ada', ['c-one']), chooser('bob', ['c-one'])];
    // Nobody is new, so nothing is asked.
    expect((await world.importPeople()).counts).toMatchObject({ refreshed: 1, known: 1 });
    expect(await world.listSubscribers()).toMatchObject([
      { address: 'ada@example.com', state: 'active', isWholePage: 0 },
      { address: 'bob@example.com', state: 'active', isWholePage: 1 },
    ]);
    const before = await world.readAll();
    world.access.clock.advance(86_400_000);
    await world.importPeople();
    expect(await world.readAll()).toEqual(before);
  });
});

describe('the people of Instatus: the key and the answers (F50, task 1909)', () => {
  it('says that a key may not read subscribers, and what to do', async () => {
    world.answerFirst = (): IPeopleAnswer => roleRefusal;
    const { importId, report } = await world.preview();
    // It is asked first, with one row, and once.
    expect(world.paths).toEqual([
      `/v2/${instatusPageId}/subscribers?status=confirmed&per_page=1&page=1`,
    ]);
    expect(findLine(report, ImportSubject.refusedSubscribers)).toMatchObject({
      title: 'Your subscribers stay at Instatus',
      text: 'This key may not read them. Make a key with the role Member there and import again; what is already here stays.',
    });
    // The rest goes on.
    expect(findLine(report, ImportSubject.components)).toMatchObject({ count: 4 });
    expect(await world.importer.subscribers.write(importId)).toMatchObject({ takenOutCount: 0 });
  });

  it('never says 0 subscribers for a refused list', async () => {
    world.answerFirst = (): IPeopleAnswer => roleRefusal;
    const { report } = await world.preview();
    expect(report.question).toBeNull();
    expect(JSON.stringify(report)).not.toMatch(/\b0 [^"]*(?:subscriber|people|address)/);
    expect(describeImportReport(report)).not.toMatch(/\b0 /);
  });

  it('reads them once another key may, also in an import that was refused before', async () => {
    world.people = [person('ada')];
    // The role is taken away after the first page: nobody is kept of whom it was read.
    world.answerFirst = (path): IPeopleAnswer | null =>
      path.endsWith('per_page=100&page=2') ? roleRefusal : null;
    const { importId } = await world.read();
    const { activeSubscriber } = ImportItemKind;
    expect(await world.staging.list(importId, activeSubscriber, '', 10)).toEqual([]);
    // Stopped before its end, so that the next reading goes on with it.
    await world.write("UPDATE importItem SET state = 'waiting' WHERE kind = 'import'");
    world.answerFirst = (): null => null;
    expect((await world.read()).importId).toBe(importId);
    expect(await world.staging.list(importId, activeSubscriber, '', 10)).toHaveLength(1);
  });

  /** Expects that the rest goes on without people, and that one sentence says why, with nothing of what came. */
  async function expectWithoutPeople(text = unexpectedText): Promise<void> {
    const { importId, report } = await world.preview();
    expect(findLine(report, ImportSubject.components)).toMatchObject({ count: 4 });
    expect(findLine(report, ImportSubject.refusedSubscribers)).toMatchObject({
      title: 'Your subscribers stay at Instatus',
      text,
    });
    expect(findLine(report, ImportSubject.refusedLists)).toBeUndefined();
    expect(report.question).toBeNull();
    const said = `${JSON.stringify(report)}${describeImportReport(report)}`;
    expect(said).not.toMatch(/\b0 [^"]*(?:subscriber|people|address)/);
    const kept = JSON.stringify(await world.query('SELECT * FROM importItem'));
    expect(`${said}${kept}${world.subscribers.logLines.join()}`).not.toMatch(/bob|sentinel/);
    expect(await world.importer.subscribers.write(importId)).toMatchObject({
      ...{ takenOutCount: 0, counts: { added: 0, asked: 0, held: 0 } },
    });
    expect(await world.listNames()).toEqual(['ada']);
  }

  it('goes on without people when a row is not as documented, and names nobody', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    const strange: ReadonlyArray<Record<string, JsonValue | undefined>> = [
      { confirmed: undefined },
      { confirmed: 'true' },
      { all: undefined },
      { components: undefined },
      { components: [{ name: 'no id' }] },
      { email: 7 },
      { approved: null },
    ];
    for (const fields of strange) {
      const row = { ...person('bob'), ...fields };
      world.paths.length = 0;
      world.answerFirst = (): IPeopleAnswer => ({ status: 200, body: [row] });
      await expectWithoutPeople();
      // The first question has told it, so nothing more is asked.
      expect(world.paths).toHaveLength(1);
    }
  });

  it('goes on without people when only a later page or the second reading is strange', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    const strange = { ...person('bob'), all: 'yes' };
    world.people = [person('ada'), person('bob')];
    world.answerFirst = (path): IPeopleAnswer | null =>
      path.endsWith('per_page=100&page=2') ? { status: 200, body: [strange] } : null;
    await expectWithoutPeople();

    world.people = [person('bob')];
    let count = 0;
    world.answerFirst = (path): IPeopleAnswer | null => {
      if (path.endsWith('per_page=100&page=1')) count += 1;
      return count === 2 ? { status: 200, body: [strange] } : null;
    };
    await expectWithoutPeople();
    expect(count).toBe(2);
  });

  it('goes on without people when the answer is no list, or the address is not there', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    const refusal = { error: { code: 'route_not_allowed', message: 'Only the documented API.' } };
    for (const answer of [
      { status: 200, body: { email: 'bob@example.com' } },
      { status: 403, body: refusal },
      { status: 404, body: {} },
    ]) {
      world.answerFirst = (): IPeopleAnswer => answer;
      await expectWithoutPeople();
    }
  });

  it('goes on without people when the list never ends', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    const body = [person('bob')];
    world.answerFirst = (): IPeopleAnswer => ({ status: 200, body });
    await expectWithoutPeople();
  });

  it('goes on without people when Instatus fails for them again and again', async () => {
    world.people = [person('ada')];
    await world.importPeople(keep);
    world.answerFirst = (): IPeopleAnswer => ({ status: 500, body: { error: 'bob@example.com' } });
    await expectWithoutPeople(
      'Instatus failed again and again when it was asked for them, so import again later; what is already here stays.',
    );
    world.answerFirst = (path): IPeopleAnswer | null =>
      path.endsWith('per_page=100&page=1') ? { status: 502, body: {} } : null;
    expect(await world.importPeople()).toMatchObject({ takenOutCount: 0 });
    expect(await world.listNames()).toEqual(['ada']);
  });

  it('has no address in a report, a log, an address or a line of the change log', async () => {
    world.people = [person('ada'), person('bob')];
    await world.importPeople(keep);
    world.people = [person('ada')];
    const { importId, report } = await world.preview();
    await world.importer.subscribers.write(importId);
    const changes = await world.query('SELECT * FROM change');
    expect(changes.length).toBeGreaterThan(0);
    const said = JSON.stringify([report, changes, world.paths, world.subscribers.logLines]);
    expect(said).not.toMatch(/@example\.com|sentinelKey/);
  });
});
