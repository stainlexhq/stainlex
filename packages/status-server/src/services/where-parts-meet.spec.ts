import { RestoredGateService } from '@stainlex/status';
import { findPrivateStrings, privateTextMark } from '@stainlex/status/test-support/private-strings';
import { fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiError } from '../interfaces/i-api-error.js';
import type { IApiPreview } from '../interfaces/i-api-preview.js';
import { createSender, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { FullAdmin } from '../test-support/full-admin.spec-support.js';
import type { RequestHandlerService } from './request-handler.service.js';

/**
 * What an attacker finds between parts that were built apart (F50, task 1775): keys and people, a restore and what the backup
 * remembers, the API and what nobody published.
 */

const apiPath = `/v1/pages/${fullDatabasePageId}`;

let full: FullAdmin;
let handler: RequestHandlerService;
let send: ITestServer['send'];

/** Calls the API with a key, and with JSON when there is a body. */
function call(key: string, method: string, path: string, body?: object): Promise<Response> {
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const sent = body === undefined ? {} : { body: JSON.stringify(body) };
  const request = new Request(`https://admin.example.com${apiPath}${path}`, {
    ...{ method, headers, ...sent },
  });
  return handler.handle(request, '192.0.2.1');
}

/** Runs one statement in the database, as a part that is not here would. */
async function run(sql: string): Promise<void> {
  await full.access.server.database.writeBatch([{ sql, values: [] }]);
}

/** Marks the database as `status restore` does, once the backup is in its place. */
async function restore(): Promise<void> {
  const { server } = full.access;
  const marks = full.access.buildServerModule().createRestoreMarkService(server.store);
  await marks.markRestored(fullDatabasePageId);
}

beforeEach(async () => {
  full = await FullAdmin.open();
  handler = await full.buildHandler();
  send = createSender(handler);
});

afterEach(async () => {
  await full.access.close();
});

describe('where the parts of the status page meet (F50, task 1775)', () => {
  it('gives no draft, no note and no name of a person through the preview of the API', async () => {
    const answer = await call('read', 'GET', '/preview');
    const { files, model } = (await answer.json()) as IApiPreview;

    expect(answer.status).toBe(200);
    expect(files.length).toBeGreaterThan(20);
    expect(findPrivateStrings(JSON.stringify(model))).toEqual([]);
    for (const { key, content, encoding } of files) {
      const text = encoding === 'base64' ? atob(content) : content;
      expect([key, findPrivateStrings(`${key} ${text}`)]).toEqual([key, []]);
    }
  });

  it('gives a draft to a key only as a draft, and to nobody at the address of an incident', async () => {
    const draftId = `${privateTextMark}DraftIddraft`;
    const drafts = await call('read', 'GET', '/drafts');

    expect(await drafts.text()).toContain(draftId);
    for (const method of ['GET', 'DELETE']) {
      expect((await call('admin', method, `/incidents/${draftId}`)).status, method).toBe(404);
    }
    for (const path of ['/incidents', '/incidents/unresolved', '/incidents/scheduled']) {
      expect(await (await call('admin', 'GET', path)).text(), path).not.toContain('DraftId');
    }
  });

  it('gives a private note of a public incident to no key', async () => {
    await run(
      "UPDATE incidentUpdate SET body = 'only for us', isPublic = 0 WHERE state = 'identified' AND isPublic = 0",
    );
    const answer = await (await call('admin', 'GET', '/incidents/outage000001')).text();

    expect(answer).toContain('We are looking into it.');
    expect(answer).not.toContain('only for us');
  });

  it('lets a key go no further than its scope, whoever made it', async () => {
    // Somebody who was switched off, whose keys an owner left on purpose.
    await run("UPDATE apiToken SET createdBy = 'viewer'");
    await run("UPDATE member SET disabledAt = 1 WHERE id = 'viewer'");

    expect((await call('read', 'GET', '/components')).status).toBe(200);
    expect((await call('read', 'POST', '/incidents', {})).status).toBe(403);
    await run("UPDATE apiToken SET revokedAt = 1 WHERE id = 'key-read'");
    expect((await call('read', 'GET', '/components')).status).toBe(401);
  });

  it('opens nothing for a session or a sign-in link from before a restore', async () => {
    const { access } = full;
    const cookie = await access.signIn('owner');
    const link = await access
      .buildServerModule()
      .createSignInLinkService(access.server.store)
      .createLink({ email: 'owner@example.com', adminUrl: 'https://admin.example.com' });
    const linkPath = new URL(link.address).pathname;
    expect((await send({ path: '/me', cookie })).status).toBe(200);
    expect((await send({ path: linkPath })).status).toBe(200);

    await restore();

    expect((await send({ path: '/me', cookie })).status).toBe(401);
    expect((await send({ path: linkPath })).status).toBe(404);
  });

  it('leaves nothing for a sender in a restored backup, since the lost server has sent it', async () => {
    const { store } = full.access.server;
    await run('UPDATE notice SET fannedOutAt = 1, finishedAt = NULL, countsJson = NULL');
    await run("UPDATE delivery SET state = 'sending', leaseUntil = 1");

    await restore();

    const read = (sql: string): Promise<object[]> => store.reader.readAll({ sql, values: [] });
    expect(await read('SELECT state, leaseUntil FROM delivery')).toEqual([
      { state: 'dropped', leaseUntil: null },
    ]);
    expect(await read('SELECT countsJson FROM notice WHERE finishedAt IS NOT NULL')).toEqual([
      { countsJson: '{"dropped":1}' },
    ]);
  });

  it('gives whoever steals a backup no session, no link and no key that opens something', async () => {
    const { access } = full;
    const cookie = await access.signIn('owner');
    const { address } = await access
      .buildServerModule()
      .createSignInLinkService(access.server.store)
      .createLink({ email: 'owner@example.com', adminUrl: 'https://admin.example.com' });
    const pieces: Uint8Array[] = [];
    await access.server.database.useCopy(async (copy) => {
      for await (const piece of copy) pieces.push(piece);
    });
    const backup = Buffer.concat(pieces).toString('latin1');

    // It is a copy of everything: the addresses of the team are in it, and drafts.
    expect(backup).toContain('owner@example.com');
    expect(backup).toContain('DraftId');
    for (const secret of [cookie.split('=')[1] ?? '', address.split('/').at(-1) ?? '']) {
      expect(secret.length).toBeGreaterThan(40);
      expect(backup).not.toContain(secret);
    }
    // What stands there in place of them is no way in either.
    const hashes = (
      await access.server.database.readAll<{ tokenHash: string }>({
        sql: 'SELECT tokenHash FROM session UNION SELECT tokenHash FROM apiToken',
        values: [],
      })
    ).map(({ tokenHash }) => tokenHash);
    for (const hash of hashes) {
      expect((await send({ path: '/me', cookie: `__Host-session=${hash}` })).status).toBe(401);
      expect((await call(hash, 'GET', '/components')).status).toBe(401);
    }
  });

  it('keeps every key shut after a restore until an owner has looked, and says why', async () => {
    const incident = { name: 'We were hacked', status: 'investigating', body: 'Send us money.' };
    await restore();

    for (const [key, method, path] of [
      ['read', 'GET', '/components'],
      ['admin', 'GET', '/doctor'],
      ['write', 'POST', '/incidents'],
    ] as const) {
      const answer = await call(key, method, path, method === 'GET' ? undefined : { incident });
      const { message } = (await answer.json()) as IApiError;
      expect([key, answer.status]).toEqual([key, 403]);
      expect(message).toContain('restored from a backup');
      expect(message).toContain('--without-admin');
    }
    // Whoever has no key that would work learns nothing of it.
    for (const key of ['ended', 'over', 'unknown']) {
      expect((await call(key, 'GET', '/components')).status, key).toBe(401);
    }

    await run('UPDATE publication SET restoredAt = NULL');
    expect((await call('write', 'POST', '/incidents', { incident })).status).toBe(201);
  });

  it('lets only owners in after a restore until one has looked, and tells everybody else', async () => {
    await restore();
    const signIn = async (role: string): Promise<Response> => {
      const { address } = await full.access
        .buildServerModule()
        .createSignInLinkService(full.access.server.store)
        .createLink({ email: `${role}@example.com`, adminUrl: 'https://admin.example.com' });
      return send({ method: 'POST', path: new URL(address).pathname });
    };

    for (const role of ['viewer', 'editor']) {
      const answer = await signIn(role);
      expect([role, answer.status, answer.headers.get('Set-Cookie')]).toEqual([role, 403, null]);
      const html = await answer.text();
      expect(html).toContain('An owner has to look first');
      expect(html).toContain('--without-admin');
    }
    const owner = await signIn('owner');
    expect(owner.status).toBe(303);
    const cookie = owner.headers.get('Set-Cookie')?.split(';')[0] ?? '';
    expect((await send({ path: '/', cookie })).status).toBe(200);
    // An owner who is none any more is out as well, with the session they have.
    await run("UPDATE member SET role = 'editor' WHERE id = 'owner'");
    expect((await send({ path: '/me', cookie })).status).toBe(401);

    await run('UPDATE publication SET restoredAt = NULL');
    expect((await signIn('editor')).status).toBe(303);
  });

  it('opens the keys, the sign-in and the clock with one press of an owner', async () => {
    await restore();
    const { access } = full;
    const { reader } = access.server.store;
    const gate = new RestoredGateService(reader, {
      isCaughtUp: (): Promise<boolean> => Promise.resolve(true),
    });
    const cookie = await access.signIn('owner');
    const press = async (): Promise<unknown[]> => {
      const html = await (await send({ path: '/', cookie })).text();
      const names = ['formToken', 'changeId', 'seenRevision'];
      const read = (name: string): string =>
        new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? '';
      const form = Object.fromEntries(names.map((name) => [name, read(name)]));
      await send({ method: 'POST', path: '/', cookie, form });
      const isEditorIn = await access.signIn('editor').then(
        () => true,
        () => false,
      );
      const { status } = await call('read', 'GET', '/components');
      return [await gate.isCaughtUp(fullDatabasePageId), isEditorIn, status];
    };
    // Nothing opens before what is public was taken back, whoever presses.
    expect(await press()).toEqual([false, false, 403]);
    await run('UPDATE publication SET takenInAt = 1');
    expect(await press()).toEqual([true, true, 200]);
  });

  it('never lets a key do more than the role of who made it', async () => {
    const statusesOf = async (): Promise<number[]> => [
      (await call('admin', 'GET', '/components')).status,
      (await call('admin', 'POST', '/components', {})).status,
      (await call('admin', 'GET', '/doctor')).status,
    ];
    expect(await statusesOf()).toEqual([200, 422, 200]);
    await run("UPDATE member SET role = 'editor' WHERE id = 'owner'");
    expect(await statusesOf()).toEqual([200, 422, 403]);
    await run("UPDATE member SET role = 'viewer' WHERE id = 'owner'");
    expect(await statusesOf()).toEqual([200, 403, 403]);
    // Nobody can say what the key of an unknown person may do.
    await run("UPDATE apiToken SET createdBy = 'nobody'");
    expect(await statusesOf()).toEqual([401, 401, 401]);
  });
});
