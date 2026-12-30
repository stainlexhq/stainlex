import { type IStatusStatement, NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { AdminAccess, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { ScreenBrowser, testPage } from '../test-support/screen-browser.spec-support.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';

type Row = Record<string, string | number | null>;

let access: AdminAccess;
let send: ITestServer['send'];
let browser: ScreenBrowser;

beforeEach(async () => {
  access = await AdminAccess.open();
  await access.server.database.writeBatch([testPage]);
  send = await access.openAdmin();
  browser = new ScreenBrowser(send, await access.signIn('owner'));
});

afterEach(async () => {
  await access.close();
});

function read(sql: string, ...values: string[]): Promise<Row[]> {
  return access.server.store.reader.readAll<Row>({ sql, values });
}

async function readMember(id: string): Promise<Row | undefined> {
  return (await read('SELECT role, disabledAt FROM member WHERE id = ?1', id))[0];
}

/** @returns the change log: who did what to whom. */
async function listChanges(): Promise<string[]> {
  const rows = await read(
    'SELECT actorId, action, targetKind, targetId FROM change ORDER BY rowid',
  );
  return rows.map((row) => Object.values(row).join(' '));
}

/** @returns the ids of the API keys that were ended. */
async function listEndedKeys(): Promise<unknown[]> {
  const rows = await read('SELECT id FROM apiToken WHERE revokedAt IS NOT NULL ORDER BY id');
  return rows.map(({ id }) => id);
}

/** Does something to one person, from their own screen. */
async function act(memberId: string, action: string, role = ''): Promise<Response> {
  await browser.open(`/people?person=${memberId}`);
  if (!browser.html.includes('changeId')) await browser.open('/people');
  return browser.submit('/people', { action, memberId, role });
}

/** Adds somebody, with the fields of the form. */
async function add(fields: Record<string, string> = {}): Promise<Response> {
  await browser.open('/people');
  const ines = { name: 'Ines Falk', email: 'ines@example.com', role: 'editor' };
  return browser.submit('/people', { action: 'add', ...ines, ...fields });
}

describe('PeopleScreenService (F50, task 1759)', () => {
  it('lists the people to an owner, and to nobody else', async () => {
    const html = await browser.open('/people');

    expect(html).toContain('<h1>People and keys</h1>');
    expect(html).toContain('viewer@example.com');
    for (const role of [MemberRole.editor, MemberRole.viewer]) {
      const cookie = await access.signIn(role);
      expect((await send({ path: '/people', cookie })).status).toBe(403);
    }
  });

  it('adds a person with a role, once however often the form is sent', async () => {
    await browser.open('/people');
    const form = { action: 'add', name: ' Ines Falk ', email: 'Ines@Example.com', role: 'editor' };
    const answers = [await browser.submit('/people', form), await browser.submit('/people', form)];

    expect(answers.map(({ status }) => status)).toEqual([303, 303]);
    expect(await read("SELECT name, email, role FROM member WHERE name LIKE 'Ines%'")).toEqual([
      { name: 'Ines Falk', email: 'ines@example.com', role: 'editor' },
    ]);
    const [{ id } = {}] = await read("SELECT id FROM member WHERE name = 'Ines Falk'");
    expect(await listChanges()).toEqual([`owner addMember member ${String(id)}`]);
    expect(JSON.stringify(await read('SELECT * FROM change'))).not.toContain('example.com');
    expect(await browser.open(answers[0]?.headers.get('Location') ?? '')).toContain('was added');
  });

  it('keeps what was typed, and says what does not fit', async () => {
    const cases = [
      [{ email: 'ines' }, 'Write it like name@example.com.'],
      [{ name: ' ' }, 'Write a name.'],
      [{ role: 'king' }, 'Choose one.'],
      [{ email: 'VIEWER@example.com' }, 'is here already'],
    ] as const;
    for (const [fields, words] of cases) {
      const answer = await add(fields);
      const html = await answer.text();

      expect(answer.status).toBe(422);
      expect(html).toContain(words);
      expect(html).toContain('aria-invalid="true"');
      expect(html).toMatch(/value="(ines|VIEWER|Ines Falk)/);
    }
    expect(await listChanges()).toEqual([]);
  });

  it('matches an added person once by a verified email', async () => {
    await add();
    const { store } = access.server;
    const { clock, random } = access.parts;
    const members = new MemberService(store.reader, random);
    const matches = new MemberMatchService(store, members, clock, random);
    const identity = { issuer: 'https://accounts.google.com', name: 'I', subject: 'ines-1' };
    const email = 'ines@example.com';

    const unverified = { ...identity, subject: 'x', email: null };
    const strangerId = await matches.match(unverified, NewMemberRole.viewer);
    const inesId = await matches.match({ ...identity, email }, NewMemberRole.viewer);

    expect(await read('SELECT name, role FROM member WHERE id = ?1', inesId)).toEqual([
      { name: 'Ines Falk', role: 'editor' },
    ]);
    expect(strangerId).not.toBe(inesId);
    await expect(
      matches.match({ ...identity, subject: 'ines-2', email }, NewMemberRole.viewer),
    ).rejects.toMatchObject({ refusal: 'knownByAnotherMethod' });
  });

  it('changes what somebody is called', async () => {
    // The name is somebody else's, so the browser offers the person's own nowhere.
    expect(await browser.open('/people?person=viewer')).not.toContain('autocomplete="name"');

    const answer = await browser.submit('/people', {
      action: 'rename',
      memberId: 'viewer',
      name: 'Rui Alves',
    });

    const html = await browser.open(answer.headers.get('Location') ?? '');
    expect(html).toContain('Rui Alves is the name now.');
    expect(await browser.open('/people')).toContain('>Rui Alves</a>');
  });

  it('changes a role, and says who did it', async () => {
    const answer = await act('viewer', 'changeRole', 'editor');

    expect(answer.status).toBe(303);
    expect(await readMember('viewer')).toMatchObject({ role: 'editor' });
    expect(await listChanges()).toEqual(['owner changeRole member viewer']);
    // The same role again is no change.
    await act('viewer', 'changeRole', 'editor');
    expect(await listChanges()).toHaveLength(1);
    expect((await act('viewer', 'changeRole', 'king')).status).toBe(422);
    expect((await act('nobody', 'changeRole', 'owner')).status).toBe(404);
  });

  it('never removes the last owner', async () => {
    for (const [action, role] of [
      ['changeRole', 'viewer'],
      ['switchOff', ''],
    ] as const) {
      const answer = await act('owner', action, role);

      expect(answer.status).toBe(409);
      expect(await answer.text()).toContain('The page needs an owner');
      expect(await readMember('owner')).toEqual({ role: 'owner', disabledAt: null });
    }
    expect(await listChanges()).toEqual([]);
    expect((await send({ path: '/people', cookie: browser.cookie })).status).toBe(200);
  });

  it('keeps one owner when two of them take each other out at the same moment', async () => {
    await act('editor', 'changeRole', 'owner');
    expect(await read("SELECT id FROM member WHERE role = 'owner'")).toHaveLength(2);
    const other = new ScreenBrowser(send, await access.signIn('editor'));
    await browser.open('/people?person=editor');
    await other.open('/people?person=owner');

    await Promise.all([
      browser.submit('/people', { action: 'switchOff', memberId: 'editor' }),
      other.submit('/people', { action: 'changeRole', memberId: 'owner', role: 'viewer' }),
    ]);

    expect(
      await read("SELECT id FROM member WHERE role = 'owner' AND disabledAt IS NULL"),
    ).toHaveLength(1);
  });

  it('switches a person off with their sessions, and lets them back in without the old ones', async () => {
    const cookie = await access.signIn('editor');

    expect((await act('editor', 'switchOff')).status).toBe(303);
    expect((await send({ path: '/me', cookie })).status).toBe(401);
    expect(await browser.open('/people')).toContain('Switched off');

    expect((await act('editor', 'letBackIn')).status).toBe(303);
    expect(await readMember('editor')).toEqual({ role: 'editor', disabledAt: null });
    expect((await send({ path: '/me', cookie })).status).toBe(401);
    expect(await listChanges()).toEqual([
      'owner switchOffMember member editor',
      'owner letMemberBackIn member editor',
    ]);
  });

  it('offers to end the keys of a person who is switched off, ticked, with their number', async () => {
    expect(await browser.open('/people?person=editor')).not.toContain('endKeys');
    const addKey = (
      id: string,
      createdBy: string,
      expiresAt: number,
      revokedAt: number | null,
    ): IStatusStatement => ({
      sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt, revokedAt)
        VALUES (?1, ?1, ?1, 'read', ?2, 0, ?3, ?4)`,
      values: [id, createdBy, expiresAt, revokedAt],
    });
    const nowMs = access.clock.now().getTime();
    await access.server.database.writeBatch([
      addKey('first', 'editor', nowMs + 1000, null),
      addKey('second', 'editor', nowMs + 1000, null),
      addKey('over', 'editor', nowMs - 1, null),
      addKey('ended', 'editor', nowMs + 1000, 5),
      addKey('mine', 'owner', nowMs + 1000, null),
    ]);

    const html = await browser.open('/people?person=editor');
    expect(html).toMatch(/name="endKeys" checked>Also end the 2 API keys they made/);

    // Whoever takes the tick away keeps the keys.
    await browser.submit('/people', { action: 'switchOff', memberId: 'editor' });
    expect(await listEndedKeys()).toEqual(['ended']);
    await act('editor', 'letBackIn');

    await browser.open('/people?person=editor');
    const form = { action: 'switchOff', memberId: 'editor', endKeys: 'on' };
    const answer = await browser.submit('/people', form);
    expect(await listEndedKeys()).toEqual(['ended', 'first', 'second']);
    expect(await browser.open(answer.headers.get('Location') ?? '')).toContain('keys they made');
    const [change] = await read('SELECT detailJson FROM change ORDER BY rowid DESC LIMIT 1');
    expect(String(change?.detailJson)).toContain('first, second');
  });

  it('offers to end the keys that can do more than a lower role, ticked', async () => {
    const nowMs = access.clock.now().getTime();
    await access.server.database.writeBatch([
      { sql: "UPDATE member SET role = 'owner' WHERE id = 'editor'", values: [] },
      ...(['read', 'write', 'admin'] as const).map((scope) => ({
        sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt)
          VALUES (?1, ?1, ?1, ?1, 'editor', 0, ?2)`,
        values: [scope, nowMs + 1000],
      })),
    ]);
    const lower = async (role: string, more: Record<string, string>): Promise<string> => {
      const html = await browser.open('/people?person=editor');
      expect(html).toMatch(/name="endKeys" checked>Also end the API keys they made that can do/);
      const form = { action: 'changeRole', memberId: 'editor', role, ...more };
      const answer = await browser.submit('/people', form);
      return browser.open(answer.headers.get('Location') ?? '');
    };

    // Whoever takes the tick away keeps the keys, which then do no more than the role.
    expect(await lower('editor', {})).toContain('has a new role.');
    expect(await listEndedKeys()).toEqual([]);
    expect(await browser.open('/people')).toContain('Does no more than an editor may');

    // The keys can go later as well, with the role as it is.
    expect(await lower('editor', { endKeys: 'on' })).toContain(
      'could do more than that have ended',
    );
    expect(await listEndedKeys()).toEqual(['admin']);
    const [change] = await read('SELECT detailJson FROM change ORDER BY rowid DESC LIMIT 1');
    expect(String(change?.detailJson)).toContain('admin');

    await lower('viewer', { endKeys: 'on' });
    expect(await listEndedKeys()).toEqual(['admin', 'write']);
    // Nothing is left that a lower role would shorten.
    expect(await browser.open('/people?person=editor')).not.toContain('that can do more');
  });

  it('signs a person out everywhere, and writes it into the log', async () => {
    const cookie = await access.signIn('editor');

    await act('editor', 'endSessions');

    expect((await send({ path: '/me', cookie })).status).toBe(401);
    expect(await readMember('editor')).toMatchObject({ disabledAt: null });
    expect(await listChanges()).toEqual(['owner endSessions member editor']);
  });

  it('leads an owner who took their own access on to a page they can open', async () => {
    await act('editor', 'changeRole', 'owner');

    expect((await act('owner', 'endSessions')).headers.get('Location')).toBe('/sign-in');
    browser = new ScreenBrowser(send, await access.signIn('owner'));
    const location = (await act('owner', 'changeRole', 'viewer')).headers.get('Location') ?? '';
    expect((await send({ path: location, cookie: browser.cookie })).status).toBe(200);
  });

  it('changes nothing after an hour, and shows the way to a new sign-in instead of the forms', async () => {
    await browser.open('/people');
    access.clock.advance(sessionRules.recentSignInMs);

    const answer = await browser.submit('/people', { action: 'endSessions', memberId: 'editor' });
    const html = await browser.open('/people?person=editor');

    expect(answer.status).toBe(401);
    expect(await listChanges()).toEqual([]);
    expect(html).toContain('href="/sign-in?returnTo=%2Fpeople%3Fperson%3Deditor"');
    expect(html).not.toContain('action="/people"');
  });

  it('writes what people are called as text, and takes no other action', async () => {
    await add({ name: '<script>alert(1)</script>' });

    expect(await browser.open('/people')).not.toContain('<script>');
    expect((await browser.submit('/people', { action: 'crown' })).status).toBe(400);
    const { cookie } = browser;
    expect((await send({ path: '/people?person=nobody', cookie })).status).toBe(404);
  });
});
