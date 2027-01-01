import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  AdminAccess,
  adminOrigin,
  type ITestRequest,
} from '../test-support/admin-access.spec-support.js';
import { AdminAssetService } from './admin-asset.service.js';

let access: AdminAccess;

beforeEach(async () => {
  access = await AdminAccess.open();
});

afterEach(async () => {
  await access.close();
});

/** Every route that needs a person or a key. */
const closedRequests: readonly ITestRequest[] = [
  { path: '/me' },
  { method: 'HEAD', path: '/me' },
  { path: '/people' },
  { method: 'POST', path: '/people', form: { formToken: '' } },
  { method: 'POST', path: '/incidents/new', form: { formToken: 'undefined' } },
  { method: 'POST', path: '/sign-out', form: {} },
  { method: 'POST', path: '/v1/pages/p/components', form: {} },
];

describe('AccessGuardService (F50, task 1746)', () => {
  it('refuses everyone without a session where a role or a key is needed', async () => {
    const cookies = [
      undefined,
      '__Host-session=',
      `__Host-session=${'A'.repeat(43)}`,
      `__Host-session=${'A'.repeat(42)}'`,
      "__Host-session=' OR 1=1 --",
    ];
    for (const cookie of cookies) {
      for (const request of closedRequests) {
        const sent = cookie === undefined ? request : { ...request, cookie };
        const { status } = await access.server.send(sent);
        expect(status, `${request.method ?? 'GET'} ${request.path} ${String(cookie)}`).toBe(401);
      }
    }
  });

  it('takes a session from its own cookie and from nothing else', async () => {
    const cookie = await access.signIn('owner');
    const token = cookie.split('=')[1] ?? '';
    const statusOf = async (request: Omit<ITestRequest, 'path'>): Promise<number> =>
      (await access.server.send({ path: '/me', ...request })).status;

    expect(await statusOf({ cookie })).toBe(200);
    expect(await statusOf({ cookie: `session=${token}` })).toBe(401);
    expect(await statusOf({ cookie: `x__Host-session=${token}` })).toBe(401);
    expect(await statusOf({ cookie: `a=b; \u00A0__Host-session=${token}` })).toBe(401);
    expect(await statusOf({ headers: { Authorization: `Bearer ${token}` } })).toBe(401);
  });

  it('opens each screen for its role and the ones above it', async () => {
    const paths = ['/me', '/incidents/new', '/people'];
    const statusesOf = async (memberId: string): Promise<number[]> => {
      const cookie = await access.signIn(memberId);
      const answers = await Promise.all(paths.map((path) => access.server.send({ path, cookie })));
      return answers.map(({ status }) => status);
    };

    expect(await statusesOf('viewer')).toEqual([200, 403, 403]);
    expect(await statusesOf('editor')).toEqual([200, 200, 403]);
    expect(await statusesOf('owner')).toEqual([200, 200, 200]);
  });

  it('touches neither the page nor the change log', async () => {
    const { database } = access.server;
    const readPages = (): Promise<object[]> =>
      database.readAll({ sql: 'SELECT * FROM page', values: [] });
    await database.writeBatch([
      {
        sql: `INSERT INTO page (id, revision, name, timeZone, settingsJson, suppressionKey)
          VALUES ('page', 7, 'Larkmoor', 'UTC', '{}', 'key')`,
        values: [],
      },
    ]);
    const pages = await readPages();
    const cookie = await access.signIn('owner');
    const { formToken } = await access.readMember(cookie);
    const form = { formToken, memberId: 'editor' };
    await access.server.send({ method: 'POST', path: '/people', cookie, form });
    await access.server.send({ method: 'POST', path: '/sign-out', cookie, form });

    expect(pages).toMatchObject([{ id: 'page', revision: 7 }]);
    expect(await readPages()).toEqual(pages);
    expect(await database.readAll({ sql: 'SELECT * FROM change', values: [] })).toEqual([]);
  });

  it('guards the admin that the module builds', async () => {
    const handler = await access.buildAdminHandler();
    const { stylePath } = await AdminAssetService.create();
    const elsewhere = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' };
    const hidden = new Request(`${adminOrigin}${stylePath}`, { headers: elsewhere });
    expect((await handler.handle(hidden, '192.0.2.7')).status).toBe(403);
    await expect(access.buildAdminHandler({ adminUrl: 'no address' })).rejects.toThrow(
      'Invalid URL',
    );

    const statuses: number[] = [];
    for (let sent = 0; sent < 301; sent += 1) {
      const request = new Request(`${adminOrigin}/healthz`);
      statuses.push((await handler.handle(request, '192.0.2.7')).status);
    }

    expect(statuses.indexOf(429)).toBe(300);
  });
});
