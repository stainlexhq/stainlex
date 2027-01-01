import { ChangeActorKind, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import {
  addPeople,
  countRecipients,
  openTellingScreens,
  readMain,
  readRecipients,
  release,
  runSql,
} from '../test-support/telling-screens.spec-support.js';

const marker = 'action="/untold"';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await openTellingScreens();
  await addPeople(screens, 'p', 307);
});
afterEach(async () => {
  await screens.close();
});

/** Notes that an update was taken in from a file, as the intake does; the update has the id of its file. */
async function noteTakenIn(updateId: string): Promise<void> {
  await runSql(
    screens,
    "INSERT INTO emergencyEntry (id, state, documentJson, seenAt) VALUES (?1, 'takenIn', '{}', 0)",
    [updateId],
  );
}

/** Writes an incident with two updates without the admin, and gives its address. */
async function writeWithoutAdmin(name = 'Reports are slow'): Promise<string> {
  const key = name
    .toLowerCase()
    .replaceAll(/[^a-z]/g, '')
    .padEnd(11, 'x')
    .slice(0, 11);
  const ids = [`${key}1`, `${key}2`] as const;
  const told = { isTellingWanted: false };
  const opening = { ...told, name, updateId: ids[0] };
  const address = await screens.openIncident(opening, ChangeActorKind.emergency);
  screens.wait(3);
  await screens.content.incidents.update(
    screens.asMember('owner', ChangeActorKind.emergency),
    address.replace(/.*\//, ''),
    { ...told, updateId: ids[1], message: 'We know what is wrong.' },
  );
  for (const id of ids) await noteTakenIn(id);
  return address;
}

describe('updates that were published without the admin (F50, task 1796)', () => {
  it('tells nobody by itself about updates made without the admin', async () => {
    await writeWithoutAdmin();
    screens.wait(10);
    await release(screens);
    expect(await countRecipients(screens)).toBe(0);
    const home = readMain(await screens.open('/'));
    expect(home).toContain('2 updates were published without the admin');
    expect(home).toContain('Subscribers were not told.');
    expect(home).toContain('Reports are slow 14:12, 14:15.');
    expect(home).toContain('Tell 307 people Do not tell them');
  });

  it('tells people of the newest update of each incident once a person says so, and asks no more', async () => {
    await writeWithoutAdmin();
    await writeWithoutAdmin('Checkout fails');
    const html = await screens.open('/');
    const once = await screens.submit(html, marker, { action: 'tell' });
    const again = await screens.submit(html, marker, { action: 'tell' });
    expect(readMain(await screens.follow(again))).toContain('People are being told.');
    expect([once.status, again.status]).toEqual([303, 303]);
    const after = readMain(await screens.follow(once));
    expect(after).toContain('People are being told.');
    expect(after).not.toContain('published without the admin');

    await release(screens);
    const updates = new Set((await readRecipients(screens)).map((line) => line.split(' ')[0]));
    expect([...updates]).toEqual(['checkoutfai2', 'reportsares2']);
    expect(await countRecipients(screens)).toBe(307);
  });

  it('tells nobody when a person decides so, and lets no viewer decide', async () => {
    await writeWithoutAdmin();
    expect(await screens.open('/', 'viewer')).not.toContain(marker);
    const html = await screens.open('/');
    const { status } = await screens.send('/untold', new URLSearchParams(), 'viewer');
    expect(status).toBe(403);
    const left = await screens.submit(html, marker, { action: 'leave' });
    expect(readMain(await screens.follow(left))).toContain('Nobody is told.');
    await release(screens);
    expect(await countRecipients(screens)).toBe(0);
    expect(await screens.open('/')).not.toContain(marker);
  });

  it('offers to tell nobody of what is no news any more', async () => {
    const address = await writeWithoutAdmin();
    screens.wait(1);
    await screens.content.incidents.update(screens.asMember('owner'), address.replace(/.*\//, ''), {
      state: IncidentState.resolved,
      message: 'Over.',
    });
    await release(screens);
    const home = readMain(await screens.open('/'));
    expect(home).toContain('It is no news any more, so nobody is told of it.');
    expect(home).not.toMatch(/Tell [\d,]+ people/);
    expect(home).toContain('Remove this note');
  });

  it('goes by the newest update of an incident, though an earlier one is no news any more', async () => {
    const address = await writeWithoutAdmin();
    screens.wait(1);
    const id = address.replace(/.*\//, '');
    const { incidents } = screens.content;
    await incidents.update(screens.asMember('owner'), id, { message: 'We are on it.' });
    await release(screens);
    screens.wait(1);
    const later = { updateId: 'reportsares3', message: 'More.', isTellingWanted: false };
    await incidents.update(screens.asMember('owner', ChangeActorKind.emergency), id, later);
    await noteTakenIn(later.updateId);

    const home = readMain(await screens.open('/'));

    expect(home).toContain('Tell 307 people');
    expect(home).not.toContain('It is no news any more');
  });

  it('does not say that people are being told when somebody else decided against it first', async () => {
    await writeWithoutAdmin();
    const html = await screens.open('/');
    await screens.submit(html, marker, { action: 'leave' });

    const late = await screens.submit(html, marker, { action: 'tell' });

    expect(readMain(await screens.follow(late))).toContain('Nobody is told.');
    await release(screens);
    expect(await countRecipients(screens)).toBe(0);
  });

  it('asks nothing about what is a week old, or while nobody can be told', async () => {
    await writeWithoutAdmin();
    const weekMs = 7 * 24 * 60 * 60_000;
    await runSql(screens, 'UPDATE incidentUpdate SET displayAt = displayAt - ?1', [weekMs]);
    expect(await screens.open('/')).not.toContain('published without the admin');
    await runSql(screens, 'UPDATE incidentUpdate SET displayAt = displayAt + ?1', [weekMs]);
    expect(await screens.open('/')).toContain('published without the admin');
    await runSql(screens, 'DELETE FROM mailTest');
    expect(await screens.open('/')).not.toContain('published without the admin');
  });
});
