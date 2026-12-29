import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { SignInLinkRefusal } from '../enums/sign-in-link-refusal.enum.js';
import type { ISignInLink } from '../interfaces/i-sign-in-link.js';
import type { ISignInLinkRequest } from '../interfaces/i-sign-in-link-request.js';
import {
  AdminAccess,
  adminOrigin,
  type ITestServer,
} from '../test-support/admin-access.spec-support.js';
import { AdminAssetService } from './admin-asset.service.js';

const minuteMs = 60_000;

let access: AdminAccess;
let send: ITestServer['send'];

/** A person, as the specs compare them. */
interface IStoredMember {
  id: string;
  name: string;
  email: string;
  role: MemberRole;
  disabledAt: number | null;
}

/** A row of the change log, as the specs compare it. */
interface IStoredChange {
  pageId: string;
  actorKind: string;
  actorId: string | null;
  action: string;
  targetKind: string;
  targetId: string;
  detailJson: string;
}

/** Starts over on a database that has these members only. */
async function startWith(roles: readonly MemberRole[]): Promise<void> {
  await access.close();
  access = await AdminAccess.open(roles);
  send = await access.openAdmin();
}

beforeEach(async () => {
  access = await AdminAccess.open();
  send = await access.openAdmin();
});

afterEach(async () => {
  await access.close();
});

/** Makes a link as the host command does. */
function createLink(request: Partial<ISignInLinkRequest> = {}): Promise<ISignInLink> {
  return access
    .buildServerModule()
    .createSignInLinkService(access.server.store)
    .createLink({ email: 'ada@example.com', adminUrl: `${adminOrigin}/`, ...request });
}

/** @returns the path of a link. */
function toPath({ address }: ISignInLink): string {
  return new URL(address).pathname;
}

/** Presses the button of a link's page. */
function pressButton(link: ISignInLink): Promise<Response> {
  return send({ method: 'POST', path: toPath(link) });
}

function readRows<TRow>(sql: string): Promise<TRow[]> {
  return access.server.store.reader.readAll<TRow>({ sql, values: [] });
}

function readMembers(): Promise<IStoredMember[]> {
  return readRows('SELECT id, name, email, role, disabledAt FROM member ORDER BY createdAt, id');
}

function readChanges(): Promise<IStoredChange[]> {
  return readRows(
    'SELECT pageId, actorKind, actorId, action, targetKind, targetId, detailJson FROM change ORDER BY at',
  );
}

/** Changes the database behind the admin's back. */
async function runSql(sql: string): Promise<void> {
  await access.server.database.writeBatch([{ sql, values: [] }]);
}

describe('SignInLinkService (F50, task 1747)', () => {
  it('makes the first person an owner', async () => {
    await startWith([]);
    const link = await createLink({ email: ' Ada@Example.com ' });

    expect(link.role).toBe(MemberRole.owner);
    expect(await readMembers()).toEqual([
      {
        id: expect.stringMatching(/^[a-z0-9]{12}$/) as string,
        name: 'ada',
        email: 'ada@example.com',
        role: 'owner',
        disabledAt: null,
      },
    ]);

    const answer = await pressButton(link);
    const cookie = answer.headers.get('Set-Cookie')?.split(';')[0] ?? '';

    expect(answer.status).toBe(303);
    expect(answer.headers.get('Location')).toBe('/');
    expect(await access.readMember(cookie)).toMatchObject({ name: 'ada', role: 'owner' });
  });

  it('works once and for 15 minutes', async () => {
    const used = await createLink({ email: 'editor@example.com' });
    const late = await createLink({ email: 'editor@example.com' });

    expect(used.expiresAt.getTime() - access.clock.now().getTime()).toBe(15 * minuteMs);
    access.clock.advance(15 * minuteMs - 1);
    const answers = await Promise.all([pressButton(used), pressButton(used)]);
    expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([303, 404]);
    expect(await readRows('SELECT * FROM session')).toHaveLength(1);
    expect((await send({ path: toPath(used) })).status).toBe(404);
    expect((await send({ path: toPath(late) })).status).toBe(200);

    access.clock.advance(1);
    const refused = await pressButton(late);
    expect(refused.status).toBe(404);
    expect(refused.headers.get('Set-Cookie')).toBeNull();
    expect(await refused.text()).toContain('This link does not work any more');
  });

  it('shows a button and does not sign in on a GET', async () => {
    const link = await createLink({ email: 'editor@example.com' });
    const before = await readChanges();

    const head = await send({ method: 'HEAD', path: toPath(link) });
    const answer = await send({ path: toPath(link) });
    const page = await answer.text();

    expect([head.status, answer.status]).toEqual([200, 200]);
    expect(head.headers.get('Set-Cookie')).toBeNull();
    expect(answer.headers.get('Set-Cookie')).toBeNull();
    expect(answer.headers.get('Cache-Control')).toBe('no-store');
    expect(page).toContain('<form method="post"><button class="button">Sign in</button></form>');
    expect(page).toContain('The editor');
    expect(page).not.toContain('editor@example.com');
    expect(await readRows('SELECT * FROM session')).toEqual([]);
    expect(await readChanges()).toEqual(before);
    expect((await pressButton(link)).status).toBe(303);
  });

  it('answers only with the instruction while there is no owner', async () => {
    await startWith([MemberRole.reader, MemberRole.editor]);
    const requests = [
      { path: '/' },
      { path: '/no-such-screen' },
      { path: '/sign-in/link/anything' },
      { method: 'POST', path: '/sign-in/link/anything' },
      { method: 'POST', path: '/sign-out', form: {} },
      { method: 'DELETE', path: '/' },
    ];
    for (const request of requests) {
      const answer = await send(request);
      expect(answer.status).toBe(401);
      expect(await answer.text()).toContain(
        'docker compose exec status stainlex status sign-in-link --email &lt;your address&gt;',
      );
    }
    const call = await send({ path: '/v1/pages/p/components' });
    expect(call.status).toBe(401);
    expect(await call.json()).toEqual({
      message: expect.stringContaining('stainlex status sign-in-link') as string,
    });
    const { stylePath } = await AdminAssetService.create();
    expect((await send({ path: stylePath })).status).toBe(200);

    const link = await createLink();
    expect((await send({ path: toPath(link) })).status).toBe(200);
    expect((await send({ path: '/no-such-screen' })).status).toBe(404);
  });

  it('counts an owner who is disabled as none', async () => {
    await runSql("UPDATE member SET disabledAt = 1 WHERE id = 'owner'");

    expect((await send({ path: '/' })).status).toBe(401);
    expect((await createLink({ email: 'owner@example.com' })).role).toBe(MemberRole.owner);
    expect((await readMembers()).find(({ id }) => id === 'owner')?.disabledAt).toBeNull();
  });

  it('tells every owner that it was used', async () => {
    await runSql(
      "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme', 'UTC', '{}', 'k')",
    );
    const link = await createLink({ role: 'owner' });
    const id = (await readMembers()).find(({ email }) => email === 'ada@example.com')?.id;
    access.clock.advance(minuteMs);
    await pressButton(link);

    // Until task 1755 alerts them, the log of the page is where the owners are told.
    const target = { pageId: 'page', targetKind: 'member', targetId: id };
    const detail = { revision: null, writtenTexts: [], replacedTexts: [] };
    const madeDetail = { ...detail, writtenTexts: [{ name: 'role', text: 'owner' }] };
    expect(await readChanges()).toEqual([
      {
        ...target,
        actorKind: 'host',
        actorId: null,
        action: 'makeSignInLink',
        detailJson: JSON.stringify(madeDetail),
      },
      {
        ...target,
        actorKind: 'member',
        actorId: id,
        action: 'useSignInLink',
        detailJson: JSON.stringify(detail),
      },
    ]);
  });

  it('keeps the token and the address out of the database and the log', async () => {
    const link = await createLink({ role: 'reader' });
    const token = toPath(link).split('/').at(-1) ?? '';

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(link.address).toBe(`${adminOrigin}/sign-in/link/${token}`);
    const attempts = await readRows<object>('SELECT * FROM signInAttempt');
    expect(attempts).toEqual([
      expect.objectContaining({ tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/) as string }),
    ]);
    expect(JSON.stringify(attempts)).not.toContain(token);
    expect(JSON.stringify(await readChanges())).not.toContain('example.com');
  });

  it('writes nothing about a known person but the link and its row in the log', async () => {
    const before = await readMembers();
    const link = await createLink({ email: 'EDITOR@example.com' });

    expect(link.role).toBe(MemberRole.editor);
    expect(await readMembers()).toEqual(before);
    expect(await readRows('SELECT * FROM signInAttempt')).toHaveLength(1);
    expect(await readChanges()).toHaveLength(1);
  });

  it('gives a new person, a known one and a disabled one the role that is named', async () => {
    await runSql("UPDATE member SET disabledAt = 1 WHERE id = 'reader'");
    await createLink({ role: 'editor' });
    await createLink({ email: 'editor@example.com', role: 'owner' });
    await createLink({ email: 'reader@example.com', role: 'reader' });

    const members = await readMembers();
    expect(Object.fromEntries(members.map(({ email, role }) => [email, role]))).toEqual({
      'ada@example.com': 'editor',
      'editor@example.com': 'owner',
      'owner@example.com': 'owner',
      'reader@example.com': 'reader',
    });
    expect(members.every(({ disabledAt }) => disabledAt === null)).toBe(true);
  });

  it.each([
    [{ email: 'ada' }, SignInLinkRefusal.emailUnreadable],
    [{ email: 'a da@example.com' }, SignInLinkRefusal.emailUnreadable],
    [{ email: `${'a'.repeat(250)}@example.com` }, SignInLinkRefusal.emailUnreadable],
    [{ email: 'ada@example.com' }, SignInLinkRefusal.roleNeeded],
    [{ email: 'owner@example.com', role: 'editor' }, SignInLinkRefusal.ownerNeeded],
  ] as const)('refuses case %#, and writes nothing', async (request, refusal) => {
    const before = await readMembers();

    await expect(createLink(request)).rejects.toMatchObject({ refusal, exitCode: 2 });
    expect(await readMembers()).toEqual(before);
    expect(await readRows('SELECT * FROM signInAttempt')).toEqual([]);
    expect(await readChanges()).toEqual([]);
  });

  it('does not take the link of somebody who was disabled since', async () => {
    const link = await createLink({ email: 'editor@example.com' });
    await runSql("UPDATE member SET disabledAt = 1 WHERE id = 'editor'");

    expect((await pressButton(link)).status).toBe(404);
  });

  it('ends the session that the browser had before', async () => {
    const before = await access.signIn('reader');
    const link = await createLink({ email: 'editor@example.com' });
    const answer = await send({ method: 'POST', path: toPath(link), cookie: before });

    expect(answer.status).toBe(303);
    expect((await access.server.send({ path: '/me', cookie: before })).status).toBe(401);
    expect(await readRows('SELECT * FROM session')).toHaveLength(1);
  });

  it('refuses the button pressed on another site', async () => {
    const link = await createLink({ email: 'editor@example.com' });
    const forged = await send({
      method: 'POST',
      path: toPath(link),
      headers: { Origin: 'https://evil.example.com', 'Sec-Fetch-Site': 'cross-site' },
    });

    expect(forged.status).toBe(403);
    expect((await pressButton(link)).status).toBe(303);
  });

  it('signs out, and takes the cookie away', async () => {
    const cookie = await access.signIn('editor');
    const { formToken } = await access.readMember(cookie);
    const signOut = { method: 'POST', path: '/sign-out', cookie };

    expect((await send({ ...signOut, form: {} })).status).toBe(403);
    const answer = await send({ ...signOut, form: { formToken } });
    expect(answer.status).toBe(303);
    expect(answer.headers.get('Location')).toBe('/sign-in');
    expect(answer.headers.get('Set-Cookie')).toMatch(/^__Host-session=; .*Max-Age=0$/);
    expect((await access.server.send({ path: '/me', cookie })).status).toBe(401);
  });
});
