import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  pageOrigin,
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

let world: SubscriberWorld;

/** Everything a browser gets, but for nothing: the status, every header and the body. */
async function describeAnswer(response: Response): Promise<object> {
  return {
    status: response.status,
    headers: [...response.headers].sort(),
    body: await response.text(),
  };
}

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('SubscriberRoutesService (F50, task 1786)', () => {
  it('says check your mail for a known and an unknown address', async () => {
    const unknown = await describeAnswer(await world.signUp(readerAddress));
    expect(unknown).toMatchObject({ status: 303 });
    expect(JSON.stringify(unknown)).toContain(`${pageOrigin}/#check-mail`);
    const { id, linkToken } = await world.readSubscriber();

    expect(await describeAnswer(await world.signUp(readerAddress))).toEqual(unknown);
    await world.confirm(linkToken);
    expect(await describeAnswer(await world.signUp(readerAddress))).toEqual(unknown);
    await world.write("UPDATE subscriber SET state = 'quarantined', quarantinedAt = 1");
    expect(await describeAnswer(await world.signUp(readerAddress))).toEqual(unknown);
    expect((await world.readSubscriber()).id).toBe(id);

    const headers = { Accept: 'application/json' };
    const known = await describeAnswer(await world.signUp(readerAddress, [], { headers }));
    expect(known).toMatchObject({ status: 204, body: '' });
    expect(
      await describeAnswer(await world.signUp('stranger@example.com', [], { headers })),
    ).toEqual(known);
  });

  it('answers before it looks at the address, so that the time of the answer tells nothing', async () => {
    const statements: string[] = [];
    const { database } = world.access.server;
    const writeBatch = database.writeBatch.bind(database);
    database.writeBatch = (batch): Promise<number[]> => {
      statements.push(...batch.map(({ sql }) => sql));
      return writeBatch(batch);
    };
    const form = { email: readerAddress, what: 'all' };
    const headers = { Origin: pageOrigin };
    const answer = await world.send({ method: 'POST', path: '/subscribe', form, headers });

    expect(answer.status).toBe(303);
    expect(statements.join()).not.toContain('subscriber');
    expect(await world.listSubscribers()).toEqual([]);
    await world.finishWork();
    expect(await world.listSubscribers()).toHaveLength(1);
  });

  it('serves no sign-in and no admin route on this port', async () => {
    const routes = world.handler.routes.map(({ method, path, role }) => [method, path, role]);
    const others = routes.filter(([, path = '']) => !/^\/assets\/[\da-f]{32}\./.test(path));
    expect(others).toEqual([
      ['GET', '/assets/<hash>.<ext>', 'none'],
      ['GET', '/brand/<colour>.css', 'none'],
      ['GET', '/confirm/<token>', 'none'],
      ['POST', '/confirm/<token>', 'none'],
      ['GET', '/healthz', 'none'],
      ['GET', '/leave/<token>', 'none'],
      ['POST', '/leave/<token>', 'none'],
      ['POST', '/manage', 'none'],
      ['GET', '/manage/<token>', 'none'],
      ['POST', '/manage/<token>', 'none'],
      ['POST', '/subscribe', 'none'],
    ]);

    const admin = await world.access.buildAdminHandler();
    const own = new Set(routes.map(([method = '', path = '']) => `${method} ${path}`));
    const adminRoutes = admin.routes.filter(({ method, path }) => !own.has(`${method} ${path}`));
    expect(adminRoutes.length).toBeGreaterThan(50);
    for (const { method, path } of adminRoutes) {
      const answer = await world.send({
        ...{ method, path: path.replace(/<\w+>/g, 'x') },
        headers: { Origin: subscriberOrigin },
      });
      expect(answer.status, `${method} ${path}`).toBe(404);
      expect(await answer.text()).not.toMatch(/sign.in|admin/i);
    }
  });

  it('takes a sign-up only from the page itself', async () => {
    const others = [
      'https://evil.example',
      'null',
      'https://status.example.com.evil.example',
      null,
    ];
    for (const Origin of others) {
      const answer = await world.signUp(readerAddress, [], { headers: { Origin } });
      expect(answer.status, String(Origin)).toBe(403);
      expect(answer.headers.get('Access-Control-Allow-Origin')).toBe(pageOrigin);
    }
    expect((await world.send({ path: '/subscribe' })).status).toBe(405);
    expect(await world.listSubscribers()).toEqual([]);

    const answer = await world.signUp(readerAddress);
    expect(answer.headers.get('Access-Control-Allow-Origin')).toBe(pageOrigin);
    expect(answer.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('lets no other site read a page with a token', async () => {
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    const page = await world.send({ path: `/confirm/${linkToken}` });

    expect(page.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(page.headers.get('Cache-Control')).toBe('no-store');
    expect(page.headers.get('Referrer-Policy')).toBe('same-origin');
  });

  it('says what is wrong with a form that cannot be right, whoever has the address', async () => {
    const wrongForms: ReadonlyArray<readonly [string, readonly string[]]> = [
      ['no address', []],
      ['one@example.com, two@example.com', []],
      [readerAddress, ['nosuchpart01']],
      [readerAddress, ['oldreports01']],
    ];
    for (const [email, parts] of wrongForms) {
      const answer = await world.signUp(email, parts);
      expect(answer.status).toBe(400);
      const page = await answer.text();
      expect(page).toContain('Check the address, and choose the whole page');
      expect(page).toContain(`href="${pageOrigin}/#get-updates"`);
      expect(page).not.toContain('example.com,');
    }
    const headers = { Accept: 'application/json' };
    expect((await world.signUp('no address', [], { headers })).status).toBe(400);
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('puts no address in a log line, a page or an address', async () => {
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    const pages = [
      await world.send({ path: `/confirm/${linkToken}` }),
      await world.confirm(linkToken),
    ];
    for (const page of pages) expect(await page.text()).not.toContain('reader');

    await world.write('DELETE FROM subscriber');
    world.access.server.database.writeBatch = (): never => {
      throw new Error(`UNIQUE failed for ${readerAddress}`);
    };
    const form = { email: readerAddress, what: 'all' };
    await world.send({ method: 'POST', path: '/subscribe', form, headers: { Origin: pageOrigin } });
    await world.finishWork();
    expect(world.logLines.length).toBeGreaterThan(0);
    expect(world.logLines.join()).not.toContain('reader');
  });
});
