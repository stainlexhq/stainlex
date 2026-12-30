import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AdminAccess } from '../test-support/admin-access.spec-support.js';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

let access: AdminAccess;

beforeEach(async () => {
  access = await AdminAccess.open();
});

afterEach(async () => {
  await access.close();
});

/** @returns the status of a screen that every member may open. */
async function openScreen(cookie: string): Promise<number> {
  return (await access.server.send({ path: '/me', cookie })).status;
}

/** Changes the member `editor` in the database, as the people screen will. */
async function changeEditor(assignment: string): Promise<void> {
  await access.server.database.writeBatch([
    { sql: `UPDATE member SET ${assignment} WHERE id = 'editor'`, values: [] },
  ]);
}

/** @returns every value in every table of the database, as text. */
async function readWholeDatabase(): Promise<string> {
  const { database } = access.server;
  const tables = await database.readAll<{ name: string }>({
    sql: "SELECT name FROM sqlite_master WHERE type = 'table'",
    values: [],
  });
  const rows = await Promise.all(
    tables.map(({ name }) => database.readAll({ sql: `SELECT * FROM ${name}`, values: [] })),
  );
  return JSON.stringify(rows);
}

describe('SessionService (F50, task 1746)', () => {
  it('changes the session at sign-in', async () => {
    const first = await access.signIn('editor');
    const second = await access.signIn('editor', first);

    expect(second).not.toBe(first);
    expect(await openScreen(first)).toBe(401);
    expect(await openScreen(second)).toBe(200);
  });

  it('ends the session of somebody else whose browser it was', async () => {
    const editor = await access.signIn('editor');
    const owner = await access.signIn('owner', editor);

    expect(await openScreen(editor)).toBe(401);
    expect((await access.readMember(owner)).name).toBe('The owner');
  });

  it('takes no session that a stranger made up beforehand', async () => {
    const planted = `__Host-session=${'A'.repeat(43)}`;
    const cookie = await access.signIn('editor', planted);

    expect(cookie).not.toBe(planted);
    expect(await openScreen(planted)).toBe(401);
  });

  it('stores only the hash of a session', async () => {
    const cookie = await access.signIn('editor');
    const token = cookie.split('=')[1] ?? '';
    const stored = await readWholeDatabase();
    const [row] = await access.server.database.readAll<{ tokenHash: string }>({
      sql: 'SELECT tokenHash FROM session',
      values: [],
    });

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(stored).toContain('The editor');
    expect(stored).not.toContain(token);
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await openScreen(`__Host-session=${row?.tokenHash ?? ''}`)).toBe(401);
  });

  it('gives the browser a cookie that no script and no other host can read', async () => {
    const response = await access.server.send({
      method: 'POST',
      path: '/sign-in/test',
      form: { memberId: 'viewer' },
    });

    expect(response.headers.get('Set-Cookie')).toMatch(
      /^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800$/,
    );
  });

  it('ends a session after seven days, however much it is used', async () => {
    const cookie = await access.signIn('viewer');
    for (let day = 1; day < 7; day += 1) {
      access.clock.advance(dayMs);
      expect(await openScreen(cookie)).toBe(200);
    }

    access.clock.advance(dayMs - 1);
    expect(await openScreen(cookie)).toBe(200);
    access.clock.advance(1);
    expect(await openScreen(cookie)).toBe(401);
  });

  it('asks for a fresh sign-in before a dangerous action', async () => {
    const cookie = await access.signIn('owner');
    const { formToken } = await access.readMember(cookie);
    const post = (path: string): Promise<Response> =>
      access.server.send({
        method: 'POST',
        path,
        cookie,
        form: { formToken, memberId: 'editor', name: 'Slow' },
      });

    access.clock.advance(hourMs - 1);
    expect((await post('/people')).status).toBe(204);
    access.clock.advance(1);
    const refused = await post('/people');
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain('Sign in again to go on');
    expect((await post('/incidents/new')).status).toBe(201);

    const fresh = await access.signIn('owner', cookie);
    expect((await access.readMember(fresh)).hasRecentSignIn).toBe(true);
  });

  it('tells somebody whose role is too low so, and not to sign in again', async () => {
    const cookie = await access.signIn('editor');
    const { formToken } = await access.readMember(cookie);
    access.clock.advance(2 * hourMs);
    const response = await access.server.send({
      method: 'POST',
      path: '/people',
      cookie,
      form: { formToken },
    });

    expect(response.status).toBe(403);
  });

  it('ends a session at once when an owner says so', async () => {
    const laptop = await access.signIn('editor');
    const phone = await access.signIn('editor');
    const owner = await access.signIn('owner');
    const otherServer = await access.openServer();
    const { formToken } = await access.readMember(owner);
    expect((await otherServer.send({ path: '/me', cookie: laptop })).status).toBe(200);

    const response = await access.server.send({
      method: 'POST',
      path: '/people',
      cookie: owner,
      form: { formToken, memberId: 'editor' },
    });

    expect(response.status).toBe(204);
    expect(await openScreen(laptop)).toBe(401);
    expect(await openScreen(phone)).toBe(401);
    expect((await otherServer.send({ path: '/me', cookie: laptop })).status).toBe(401);
    expect(await openScreen(owner)).toBe(200);
  });

  it('trusts no session of a clock that ran fast and was set back', async () => {
    access.clock.advance(dayMs);
    const cookie = await access.signIn('owner');
    expect(await openScreen(cookie)).toBe(200);
    access.clock.advance(-60_000);
    expect(await openScreen(cookie)).toBe(200);

    access.clock.advance(-1);
    expect(await openScreen(cookie)).toBe(401);
  });

  it('takes no sign-in in the future for a recent one', async () => {
    const cookie = await access.signIn('owner');
    const setFreshAt = (freshAt: number): Promise<number[]> =>
      access.server.database.writeBatch([
        { sql: 'UPDATE session SET freshAt = ?1', values: [freshAt] },
      ]);
    const nowMs = access.clock.now().getTime();

    await setFreshAt(nowMs + hourMs - 1);
    expect((await access.readMember(cookie)).hasRecentSignIn).toBe(true);
    await setFreshAt(nowMs + hourMs);
    expect((await access.readMember(cookie)).hasRecentSignIn).toBe(false);
  });

  it('ends the sessions of a person in the same batch as another change to them', async () => {
    const cookie = await access.signIn('editor');
    const { sessions, store } = access.server;
    const disable = { sql: "UPDATE member SET disabledAt = 1 WHERE id = 'editor'", values: [] };
    const fail = { sql: "INSERT INTO member (id) VALUES ('editor')", values: [] };
    const end = sessions.buildMemberSessionsEnd('editor');

    await expect(store.outsideWrites.write([disable, end, fail])).rejects.toThrow();
    expect(await openScreen(cookie)).toBe(200);
    await store.outsideWrites.write([disable, end]);
    await changeEditor('disabledAt = NULL');
    expect(await openScreen(cookie)).toBe(401);
  });

  it('ends the session of the browser at sign-out, and takes its cookie away', async () => {
    const laptop = await access.signIn('viewer');
    const phone = await access.signIn('viewer');
    const { formToken } = await access.readMember(laptop);
    const response = await access.server.send({
      method: 'POST',
      path: '/sign-out',
      cookie: laptop,
      form: { formToken },
    });

    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-session=; .*Max-Age=0$/);
    expect(await openScreen(laptop)).toBe(401);
    expect(await openScreen(phone)).toBe(200);
  });

  it('believes the role and the state of the person now, not at the sign-in', async () => {
    const cookie = await access.signIn('editor');
    const statusOf = async (path: string): Promise<number> =>
      (await access.server.send({ path, cookie })).status;
    expect(await statusOf('/incidents/new')).toBe(200);

    await changeEditor("role = 'viewer'");
    expect(await statusOf('/incidents/new')).toBe(403);
    await changeEditor('disabledAt = 1');
    expect(await statusOf('/me')).toBe(401);
  });

  it('starts no session for somebody who is disabled or not there', async () => {
    await changeEditor('disabledAt = 1');
    for (const memberId of ['editor', 'nobody']) {
      const response = await access.server.send({
        method: 'POST',
        path: '/sign-in/test',
        form: { memberId },
      });

      expect(response.status).toBe(403);
      expect(response.headers.has('Set-Cookie')).toBe(false);
    }
    expect(
      await access.server.database.readAll({ sql: 'SELECT * FROM session', values: [] }),
    ).toEqual([]);
  });
});
