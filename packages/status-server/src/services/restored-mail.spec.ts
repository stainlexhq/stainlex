import {
  ChangeActorKind,
  createStatusModule,
  IncidentState,
  type IStatusClockServices,
  type IStatusContentServices,
  RestoredGateService,
} from '@stainlex/status';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '@stainlex/status/test-support/in-memory-publish-target';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readerAddress, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';
import { ImportQuestionPartService } from './import-question-part.service.js';
import { LeaveRecordService } from './leave-record.service.js';
import { MailPauseService } from './mail-pause.service.js';
import { RestoreMarkService } from './restore-mark.service.js';

/**
 * That nobody gets the same mail twice after `status restore` (F50, design part 3 §16.2). In each test the database is that of the
 * backup, and the lost server did meanwhile what it was to do: whatever was due before the restore, it may have sent.
 */

const minuteMs = 60_000;
const member = { kind: ChangeActorKind.member, id: 'owner' };

let world: SubscriberWorld;
let files: InMemoryPublishTarget;
let content: IStatusContentServices;
let clockwork: IStatusClockServices;
let marks: RestoreMarkService;
let changeCount: number;

beforeEach(async () => {
  files = new InMemoryPublishTarget();
  world = await SubscriberWorld.open(true, files);
  const { access } = world;
  const { store } = access.server;
  const statusModule = createStatusModule(access.parts);
  content = statusModule.createContentServices(store);
  const gate = new RestoredGateService(store.reader, new SettableGate());
  clockwork = statusModule.createClockServices(store, gate);
  marks = new RestoreMarkService(store, access.clock, access.parts.random);
  changeCount = 0;
  await world.subscribe(readerAddress);
  await world.createMailPart().run();
  world.mailer.mails.length = 0;
});

afterEach(async () => {
  await world.close();
});

function describeChange(): Parameters<IStatusContentServices['downtimes']['open']>[0] {
  changeCount += 1;
  return {
    seenRevision: null,
    change: { id: `change-${String(changeCount)}`, pageId: 'page', actor: member },
  };
}

/** Plans an hour of downtime that nobody is told of yet. */
async function plan(startsInMinutes: number): Promise<string> {
  const scheduledFor = world.access.clock.now().getTime() + startsInMinutes * minuteMs;
  const { target } = await content.downtimes.open(describeChange(), {
    ...{ name: 'Database upgrade', message: 'Planned.', isTellingWanted: false },
    ...{ scheduledFor, scheduledUntil: scheduledFor + 60 * minuteMs },
  });
  return target.id;
}

/** Restores the backup now, and has an owner press the button some minutes later. */
async function restore(
  pressAfterMinutes: number,
  target: InMemoryPublishTarget | null = files,
): Promise<void> {
  await marks.markRestored('page');
  world.access.clock.advance(pressAfterMinutes * minuteMs);
  await world.write('UPDATE publication SET takenInAt = 1, publishedRevision = 99');
  await marks.confirm(describeChange().change);
  await new LeaveRecordService(world.access.server.store, target, world.access.clock).run();
}

/** Lets some minutes pass, and the server work in each of them. */
async function work(minutes: number): Promise<void> {
  for (let minute = 0; minute <= minutes; minute += 1) {
    if (minute > 0) world.access.clock.advance(minuteMs);
    await clockwork.timeSteps.takeDueSteps('page');
    await clockwork.downtimeReminders.remindDue('page');
    await world.write('UPDATE publication SET publishedRevision = 99');
    await world.createMailPart().run();
  }
}

/** @returns the subjects of the mails that went out. */
function listSubjects(): string[] {
  return world.mailer.mails.map(({ subject }) => subject);
}

/** Imports people who have no proof, as a list or an account of Statuspage does. */
async function importPeople(...emails: readonly string[]): Promise<void> {
  const { store } = world.access.server;
  const { imports } = world.access.buildServerModule().createSubscriberTools(store);
  const bytes = new TextEncoder().encode(
    ['email,whole_page', ...emails.map((one) => `${one},yes`)].join('\n'),
  );
  await imports.import(member, { bytes, ownerWords: null, isDryRun: false });
}

/** Lets a server ask the people of imports, and send what waits, for some minutes. */
async function ask(target: InMemoryPublishTarget | null = files): Promise<void> {
  const { clock, parts, server } = world.access;
  const questions = new ImportQuestionPartService({
    ...{ store: server.store, files: target, clock, random: parts.random },
    sendSwitch: { isOn: (): Promise<boolean> => Promise.resolve(true) },
    pauses: new MailPauseService(server.store.reader, clock),
  });
  for (let minute = 0; minute < 3; minute += 1) {
    await questions.run();
    await world.createMailPart().run();
    clock.advance(minuteMs);
  }
}

/** Forgets that anybody was asked, as the backup from before it does. */
async function forgetQuestions(): Promise<void> {
  await world.write("DELETE FROM notice WHERE kind = 'confirm'");
  await world.write("UPDATE importedRow SET kind = 'waitingQuestion' WHERE kind = 'askedQuestion'");
}

/** @returns who got a mail. */
function listReaders(): string[] {
  return world.mailer.mails.map(({ to }) => to).toSorted();
}

describe('the question of an import after a restore (F50, the proof of M25)', () => {
  const ada = 'ada@example.com';
  const bob = 'bob@example.com';

  it('asks nobody twice whom the lost server asked after the backup, and does ask the others', async () => {
    await importPeople(ada);
    await ask();
    expect(listReaders()).toEqual([ada]);
    await forgetQuestions();
    await importPeople(bob);

    await restore(1);
    await ask();
    expect(listReaders()).toEqual([ada, bob]);
  });

  it('asks nobody twice when the same list is imported again, since the backup is from before the import', async () => {
    await importPeople(ada);
    await ask();
    for (const table of ['notice', 'importedRow', 'subscriber']) {
      await world.write(`DELETE FROM ${table}`);
    }
    await restore(1);
    await importPeople(ada, bob);
    await ask();
    expect(listReaders()).toEqual([ada, bob]);
    const kept = await world.read('SELECT externalId FROM importedRow');
    expect(JSON.stringify(kept)).not.toContain(await world.hash(ada));
  });

  it('asks nobody before the note is in the private store, and names nobody when it is not taken', async () => {
    await importPeople(ada);
    files.fault = PublishTargetFault.refuseAll;
    const failure = await ask().catch((error: unknown) => String(error));
    expect(failure).toContain('tries again every minute');
    expect(failure).not.toContain(await world.hash(ada));
    expect(await world.read("SELECT 1 FROM delivery WHERE state = 'waiting'")).toEqual([]);

    files.fault = null;
    await ask();
    expect(listReaders()).toEqual([ada]);
    const [[key, file] = ['', undefined]] = [...files.files];
    expect(key).toBe(`asked/page/${await world.hash(ada)}`);
    expect(new TextDecoder().decode(file?.bytes)).not.toContain('example.com');
  });

  it('asks nobody who waited in the backup when there is no private store', async () => {
    await importPeople(ada);
    files = new InMemoryPublishTarget();
    await restore(1, null);
    await ask(null);
    expect(listReaders()).toEqual([]);
    await importPeople(bob);
    await ask(null);
    expect(listReaders()).toEqual([bob]);
  });

  it('does not take a note for a question that was asked when the server only starts anew', async () => {
    await importPeople(ada);
    // It stopped between the note and the mail.
    const key = `asked/page/${await world.hash(ada)}`;
    await files.write(key, new Uint8Array(), { contentType: '', cacheControl: '' });
    await new LeaveRecordService(world.access.server.store, files, world.access.clock).run();
    await ask();
    expect(listReaders()).toEqual([ada]);
  });
});

describe('mail after a restore (F50, the proof of M25)', () => {
  it('sends no reminder that was due before the restore, and does send one that is due after it', async () => {
    await plan(120);
    world.access.clock.advance(65 * minuteMs);
    await restore(5);
    await work(10);
    expect(listSubjects()).toEqual([]);

    await plan(120);
    world.access.clock.advance(55 * minuteMs);
    await restore(10);
    await work(10);
    expect(listSubjects()).toEqual([expect.stringContaining('Reminder')]);
  });

  it('sends no reminder that was due in the minute of the restore', async () => {
    await plan(120);
    world.access.clock.advance(60 * minuteMs);
    await restore(1);
    await work(10);
    expect(listSubjects()).toEqual([]);
  });

  it('tells of no start or end that was due before the restore, puts it on the page, and tells of the next one', async () => {
    const id = await plan(70);
    // The reminder is not what this is about.
    await content.downtimes.change(describeChange(), id, { isReminding: false });
    world.access.clock.advance(75 * minuteMs);
    await restore(5);
    await work(0);
    expect(await content.downtimes.read('page', id)).toMatchObject({
      state: IncidentState.inProgress,
    });
    expect(listSubjects()).toEqual([]);

    // It ends an hour after its start, which is after the restore.
    await work(60);
    expect(listSubjects()).toEqual([expect.stringContaining('Database upgrade')]);

    world.mailer.mails.length = 0;
    const next = await plan(70);
    await content.downtimes.change(describeChange(), next, { isReminding: false });
    await work(75);
    expect(listSubjects()).toHaveLength(1);
    world.access.clock.advance(60 * minuteMs);
    await restore(2);
    await work(5);
    expect(await content.downtimes.read('page', next)).toMatchObject({
      state: IncidentState.completed,
    });
    expect(listSubjects()).toHaveLength(1);
  });

  it('sends no update and no mail to confirm that waited in the backup, and one to whoever signs up again', async () => {
    const opening = {
      ...{ name: 'Payments fail', state: IncidentState.investigating, message: 'We look.' },
      components: [],
    };
    const { target } = await content.incidents.open(describeChange(), opening);
    await world.signUp('new@example.com');
    await restore(5);
    await work(5);
    expect(listSubjects()).toEqual([]);

    await content.incidents.update(describeChange(), target.id, { message: 'We know more.' });
    await world.signUp('new@example.com');
    await work(0);
    expect(world.mailer.mails.map(({ to }) => to).toSorted()).toEqual([
      ...['new@example.com', readerAddress],
    ]);
  });

  it('asks no more whether to tell people of what was written without the admin before the backup', async () => {
    await world.write(
      `INSERT INTO emergencyEntry (id, state, documentJson, seenAt) VALUES ('old', 'takenIn', '{}', 0), ('unsettled', 'conflict', '{}', 0)`,
    );
    await restore(5);
    expect(await world.read('SELECT id, isTellingDecided FROM emergencyEntry ORDER BY id')).toEqual(
      [
        { id: 'old', isTellingDecided: 1 },
        { id: 'unsettled', isTellingDecided: 0 },
      ],
    );
  });
});
