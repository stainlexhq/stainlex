import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type ITestRequest, AdminAccess } from '../test-support/admin-access.spec-support.js';

const minuteMs = 60_000;

let access: AdminAccess;

beforeEach(async () => {
  access = await AdminAccess.open();
});

afterEach(async () => {
  await access.close();
});

/** Sends the same request several times in a row. */
async function sendTimes(count: number, request: ITestRequest): Promise<number[]> {
  const statuses: number[] = [];
  for (let sent = 0; sent < count; sent += 1) {
    statuses.push((await access.server.send(request)).status);
  }
  return statuses;
}

/** @returns a report of an incident by a new session of the editor. */
async function createReport(): Promise<ITestRequest> {
  const cookie = await access.signIn('editor');
  const { formToken } = await access.readMember(cookie);
  return { method: 'POST', path: '/incidents/new', cookie, form: { formToken, name: 'Slow' } };
}

describe('RateLimitService (F50, task 1746)', () => {
  it('answers 429 with Retry-After over the limit', async () => {
    const report = await createReport();
    expect(new Set(await sendTimes(30, report))).toEqual(new Set([201]));

    access.clock.advance(20_500);
    const refused = await access.server.send(report);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('40');
    expect(await refused.text()).toContain('Too many requests');

    access.clock.advance(39_499);
    expect((await access.server.send(report)).headers.get('Retry-After')).toBe('1');
    access.clock.advance(1);
    expect((await access.server.send(report)).status).toBe(201);
  });

  it('allows 300 reads a minute for a session and 300 requests for an address', async () => {
    const cookie = await access.signIn('viewer');
    for (const request of [{ path: '/me', cookie }, { path: '/healthz' }]) {
      const statuses = await sendTimes(301, request);

      expect(new Set(statuses.slice(0, 300))).toEqual(new Set([200]));
      expect(statuses[300]).toBe(429);
    }
  });

  it('allows sixty requests to sign in in ten minutes for an address, which an office may share', async () => {
    const signIn = { path: '/sign-in', address: '203.0.113.5' };

    expect((await sendTimes(61, signIn)).lastIndexOf(200)).toBe(59);
    access.clock.advance(10 * minuteMs - 1);
    expect((await access.server.send(signIn)).status).toBe(429);
    access.clock.advance(1);
    expect((await access.server.send(signIn)).status).toBe(200);
  });

  it('holds over a restart and over two servers', async () => {
    const report = await createReport();
    const otherServer = await access.openServer();
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        (index % 2 === 0 ? access.server : otherServer).send(report),
      ),
    );

    expect(answers.filter(({ status }) => status === 201)).toHaveLength(30);
    expect((await (await access.openServer()).send(report)).status).toBe(429);
  });

  it('writes nothing for a request over the limit', async () => {
    const signIn = { path: '/sign-in' };
    const readCounts = (): Promise<object[]> =>
      access.server.database.readAll({ sql: 'SELECT * FROM rateCount', values: [] });
    await sendTimes(60, signIn);
    const counts = await readCounts();
    access.clock.advance(1_000);

    expect(await sendTimes(3, signIn)).toEqual([429, 429, 429]);
    expect(await readCounts()).toEqual(counts);
  });

  it('lets no stranger use up the limit of a member', async () => {
    const report = await createReport();
    const cookie = report.cookie ?? '';
    const elsewhere = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' };
    const forged = { Origin: 'https://evil.example.com', 'Sec-Fetch-Site': 'cross-site' };
    const strangers: ITestRequest[] = [
      { ...report, headers: forged },
      { ...report, form: { name: 'Slow' } },
      { path: '/sign-in', headers: elsewhere },
      { method: 'POST', path: '/sign-in/test', form: { memberId: 'editor' }, headers: forged },
    ];
    for (const stranger of strangers) {
      expect(new Set(await sendTimes(61, stranger))).toEqual(new Set([403]));
    }
    expect(
      new Set(await sendTimes(31, { path: '/me', cookie: `${cookie.slice(0, -4)}AAAA` })),
    ).toEqual(new Set([401]));

    expect((await access.server.send(report)).status).toBe(201);
    expect((await access.server.send({ path: '/sign-in' })).status).toBe(200);
  });

  it('limits the tries for an account without locking its owner out', async () => {
    const { rateLimits, database } = access.server;
    const tryAccount = (address: string): Promise<void> =>
      rateLimits.countAccountSignIn('ada@example.com', address);
    for (let tries = 0; tries < 5; tries += 1) {
      await tryAccount('203.0.113.66');
    }

    await expect(tryAccount('203.0.113.66')).rejects.toMatchObject({
      status: 429,
      headers: new Map([['Retry-After', '3600']]),
    });
    await expect(tryAccount('192.0.2.10')).resolves.toBeUndefined();
    await expect(
      rateLimits.countAccountSignIn('bob@example.com', '203.0.113.66'),
    ).resolves.toBeUndefined();
    const rows = await database.readAll({ sql: 'SELECT * FROM rateCount', values: [] });
    expect(JSON.stringify(rows)).not.toMatch(/example|203|192/);
  });

  it('counts the whole network of an IPv6 address as one', async () => {
    const networkStatuses: number[] = [];
    for (let host = 1; host <= 61; host += 1) {
      const address = `2001:db8:0:1::${host.toString(16)}`;
      networkStatuses.push((await access.server.send({ path: '/sign-in', address })).status);
    }

    expect(networkStatuses.indexOf(429)).toBe(60);
    const sameNetwork = { path: '/sign-in', address: '2001:0db8:0000:0001:ffff::' };
    expect((await access.server.send(sameNetwork)).status).toBe(429);
    const nextNetwork = { path: '/sign-in', address: '2001:db8:0:2::1' };
    expect((await access.server.send(nextNetwork)).status).toBe(200);
  });

  it('goes on after the clock was set back', async () => {
    const signIn = { path: '/sign-in' };
    await sendTimes(60, signIn);
    access.clock.advance(-60 * minuteMs);

    expect((await sendTimes(61, signIn)).lastIndexOf(200)).toBe(59);
  });
});
