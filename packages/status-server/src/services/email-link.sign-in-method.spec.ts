import {
  NewMemberRole,
  type IStatusMail,
  type IStatusMailOutcome,
  type IStatusStatement,
  type IStatusStore,
  StatusMailVerdict,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import { FakeGuardedFetch } from '../test-support/fake-guarded-fetch.spec-support.js';
import { FakeHttpRequester } from '../test-support/tick-world.spec-support.js';
import { AdminAccess, adminOrigin } from '../test-support/admin-access.spec-support.js';
import type { RequestHandlerService } from './request-handler.service.js';

const minuteMs = 60_000;
const accepted: IStatusMailOutcome = { verdict: StatusMailVerdict.accepted, reason: null };

let access: AdminAccess;
let clientAddress: string;
let handler: RequestHandlerService;
let mails: IStatusMail[];
let outcome: IStatusMailOutcome;
let reports: string[];
let waitingWork: Array<() => Promise<void>>;

/** Starts the admin over the database, with these settings. */
async function openAdmin(options: Partial<IAdminHandlerOptions> = {}): Promise<void> {
  handler = await access.buildServerModule().createAdminHandler({
    store: access.server.store,
    publishTarget: access.publishTarget,
    guardedFetch: new FakeGuardedFetch(),
    httpRequester: new FakeHttpRequester(),
    adminUrl: adminOrigin,
    publicUrl: null,
    generator: '0.0.0-test',
    trustedProxies: 0,
    catchUpGate: new SettableGate(),
    signIn: { emailLink: true },
    mail: {
      mailer: {
        send: (mail) => {
          mails.push(mail);
          return Promise.resolve(outcome);
        },
      },
      runAfterAnswer: (work) => {
        waitingWork.push(work);
      },
    },
    reportFailure: (line) => {
      reports.push(line);
    },
    ...options,
  });
}

beforeEach(async () => {
  access = await AdminAccess.open();
  clientAddress = '192.0.2.1';
  mails = [];
  outcome = accepted;
  reports = [];
  waitingWork = [];
  await openAdmin();
});

afterEach(async () => {
  await access.close();
});

/** Sends a request as a browser does: a post from our own page, a GET from a mail program. */
function send(path: string, cookie = '', form?: Record<string, string>): Promise<Response> {
  const isPost = form !== undefined;
  const headers = new Headers({
    Cookie: cookie,
    'Sec-Fetch-Site': isPost ? 'same-origin' : 'cross-site',
    'Sec-Fetch-Dest': 'document',
  });
  if (isPost) headers.set('Origin', adminOrigin);
  const request = new Request(`${adminOrigin}${path}`, {
    method: isPost ? 'POST' : 'GET',
    headers,
    body: isPost ? new URLSearchParams(form) : null,
  });
  return handler.handle(request, clientAddress);
}

/** Does what the server left for after the answers. */
async function finishWork(): Promise<void> {
  await Promise.all(waitingWork.splice(0).map((work) => work()));
}

/** @returns the cookie of an answer, as the browser sends it back. */
function readCookie(answer: Response): string {
  return answer.headers.get('Set-Cookie')?.split(';')[0] ?? '';
}

/** Asks for a link, waits for the mail, and gives the browser's cookie. */
async function askForLink(email = 'editor@example.com', cookie = ''): Promise<string> {
  const answer = await send('/sign-in/emailLink', cookie, { email });
  expect(answer.status).toBe(200);
  await finishWork();
  return readCookie(answer);
}

/** @returns the path of the link in the newest mail. */
function readLinkPath(): string {
  const address = /https:\/\/\S+/.exec(mails.at(-1)?.text ?? '')?.[0] ?? '';
  return new URL(address).pathname;
}

function readRows(table: string): Promise<object[]> {
  return access.server.store.reader.readAll({ sql: `SELECT * FROM ${table}`, values: [] });
}

/** Changes the database behind the admin's back. */
async function runSql(sql: string): Promise<void> {
  await access.server.database.writeBatch([{ sql, values: [] }]);
}

/** @returns the first server's store, which also writes down every statement it is given. */
function recordStatements(statements: string[]): IStatusStore {
  const { store } = access.server;
  const record = ({ sql }: IStatusStatement): void => {
    statements.push(sql);
  };
  const { reader, outsideWrites } = store;
  const readAll = reader.readAll.bind(reader);
  const write = outsideWrites.write.bind(outsideWrites);
  vi.spyOn(reader, 'readAll').mockImplementation((statement) => {
    record(statement);
    return readAll(statement);
  });
  vi.spyOn(outsideWrites, 'write').mockImplementation((batch) => {
    batch.forEach(record);
    return write(batch);
  });
  return store;
}

describe('EmailLinkSignInMethod (F50, task 1758)', () => {
  it('works only in the browser that asked', async () => {
    const cookie = await askForLink();
    const path = readLinkPath();
    const otherCookie = await askForLink();

    for (const wrongCookie of ['', otherCookie]) {
      expect((await send(path, wrongCookie)).status).toBe(404);
      const refused = await send(path, wrongCookie, {});
      expect([refused.status, refused.headers.get('Set-Cookie')]).toEqual([404, null]);
      expect(await refused.text()).toContain('only in the browser that asked for it');
    }
    const answer = await send(path, cookie, {});

    expect([answer.status, answer.headers.get('Location')]).toEqual([303, '/']);
    expect(await access.readMember(readCookie(answer))).toMatchObject({ id: 'editor' });
    expect(await readRows('session')).toEqual([expect.objectContaining({ method: 'emailLink' })]);
  });

  it('leads on to the page the person wanted, and stands on the screen of their account', async () => {
    await runSql(
      "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme', 'UTC', '{}', 'k')",
    );
    const screen = await send('/sign-in?returnTo=%2Fcomponents');
    const cookie = `${readCookie(screen)}; ${await askForLink()}`;

    const answer = await send(readLinkPath(), cookie, {});
    const account = await (await send('/me', readCookie(answer))).text();

    expect(answer.headers.get('Location')).toBe('/components');
    expect(account).toMatch(/Link by email<\/span><span class="state state-ok">.*Works/);
    await runSql("UPDATE memberIdentity SET issuer = 'https://accounts.google.com'");
    expect(await (await send('/me', readCookie(answer))).text()).toContain(
      'Only for people who sign in no other way.',
    );
  });

  it('is not used up by a mail scanner', async () => {
    const cookie = await askForLink();
    const path = readLinkPath();

    await send(path);
    const page = await send(path, cookie);
    expect([page.status, page.headers.get('Set-Cookie')]).toEqual([200, null]);
    expect(await page.text()).toContain(
      '<form method="post"><button class="button">Sign in</button></form>',
    );
    expect(await readRows('session')).toEqual([]);
    expect((await send(path, cookie, {})).status).toBe(303);
  });

  it('answers the same for a known and an unknown address', async () => {
    const statements: string[] = [];
    await openAdmin({ store: recordStatements(statements) });
    // The first request of a server also looks whether there is an owner.
    await send('/sign-in/emailLink');
    const answers = [];
    for (const email of ['editor@example.com', 'nobody@example.com']) {
      statements.length = 0;
      const answer = await send('/sign-in/emailLink', '', { email });
      const cookie = answer.headers.get('Set-Cookie')?.replace(/=[\w-]{43};/, '=secret;');
      // The page repeats what was typed, and nothing else in it may differ.
      const body = (await answer.text()).replaceAll(email, 'what was typed');
      answers.push({ status: answer.status, cookie, body, statements: [...statements] });
    }

    // Nothing that depends on the person happens before the answer: no search for them, and no mail.
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.body).toContain(
      'If <b>what was typed</b> can sign in by email, a link is on its way.',
    );
    expect(answers[0]?.body).toContain('Links go only to people whom an owner');
    expect(answers[0]?.statements.join()).not.toContain('member');
    expect([mails, waitingWork.length]).toEqual([[], 2]);

    await finishWork();
    expect(mails.map(({ to }) => to)).toEqual(['editor@example.com']);
    expect(await readRows('member')).toHaveLength(3);
  });

  it('limits links per address', async () => {
    // From one place: five an hour, in whatever capitals, and for an address that nobody has too.
    for (const name of ['editor', 'nobody']) {
      const statuses = [];
      for (let count = 0; count < 6; count += 1) {
        const email = `${count % 2 === 0 ? name : name.toUpperCase()}@example.com`;
        statuses.push((await send('/sign-in/emailLink', '', { email })).status);
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    }
    await finishWork();
    expect(mails).toHaveLength(5);

    // Somebody else's tries do not shut the person out.
    clientAddress = '198.51.100.7';
    await askForLink();
    expect(mails).toHaveLength(6);
    access.clock.advance(60 * minuteMs);
    clientAddress = '192.0.2.1';
    await askForLink();
    expect(mails).toHaveLength(7);
    expect(reports).toEqual([]);
  });

  it('stops a flood of one mailbox from many places, and tells the host once', async () => {
    for (let place = 1; place <= 23; place += 1) {
      clientAddress = `198.51.100.${String(place)}`;
      // The page does not tell: it would say that the address is known.
      await askForLink();
    }
    const report = 'A sign-in mail was not sent: one mailbox gets 20 an hour';
    expect(mails).toHaveLength(20);
    expect(reports).toEqual([report]);

    await askForLink('owner@example.com');
    expect(mails).toHaveLength(21);
    access.clock.advance(60 * minuteMs);
    await askForLink();
    expect([mails.length, reports]).toEqual([22, [report]]);
  });

  it('still sends links to a browser the person has signed in with while others use up the mailbox', async () => {
    await runSql(
      "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme', 'UTC', '{}', 'k')",
    );
    /** Signs in by email, and gives the cookie by which the browser is known afterwards. */
    const signInOnce = async (email: string): Promise<string> => {
      const cookie = await askForLink(email);
      const cookies = (await send(readLinkPath(), cookie, {})).headers.getSetCookie();
      expect(cookies[1]).toMatch(
        /^__Host-known-browser=[\w-]{43}\.[\da-f]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=15552000$/,
      );
      return cookies[1]?.split(';')[0] ?? '';
    };
    const known = await signInOnce('editor@example.com');
    const ofAnother = await signInOnce('viewer@example.com');
    for (let place = 1; place <= 20; place += 1) {
      clientAddress = `198.51.100.${String(place)}`;
      await askForLink();
    }
    mails = [];
    clientAddress = '192.0.2.50';

    const madeUp = known.replace(/\.[\da-f]/, (start) => (start === '.0' ? '.1' : '.0'));
    for (const cookie of ['', ofAnother, madeUp]) await askForLink('editor@example.com', cookie);
    expect(mails).toEqual([]);
    clientAddress = '192.0.2.51';
    for (let count = 1; count <= 5; count += 1) await askForLink('editor@example.com', known);
    expect(mails).toHaveLength(5);
    // Those are all it has, also from elsewhere.
    clientAddress = '192.0.2.52';
    await askForLink('editor@example.com', known);
    expect(mails).toHaveLength(5);
  });

  it('gives the browser a cookie that no script and no other host can read', async () => {
    const answer = await send('/sign-in/emailLink', '', { email: 'editor@example.com' });

    expect(answer.headers.get('Set-Cookie')).toMatch(
      /^__Host-email-link=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=900$/,
    );
  });

  it('ends the session that the browser had before', async () => {
    const before = await access.signIn('viewer');
    const cookie = await askForLink();

    expect((await send(readLinkPath(), `${cookie}; ${before}`, {})).status).toBe(303);
    expect((await access.server.send({ path: '/me', cookie: before })).status).toBe(401);
    expect(await readRows('session')).toHaveLength(1);
  });

  it('works once and for 15 minutes', async () => {
    const cookie = await askForLink();
    const used = readLinkPath();
    expect(await askForLink('editor@example.com', cookie)).toBe(cookie);
    const late = readLinkPath();

    access.clock.advance(15 * minuteMs - 1);
    const answers = await Promise.all([send(used, cookie, {}), send(used, cookie, {})]);
    expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([303, 404]);
    access.clock.advance(1);
    expect((await send(late, cookie, {})).status).toBe(404);
    expect(await readRows('session')).toHaveLength(1);
  });

  it('can be left out of status.yml', async () => {
    for (const options of [{ signIn: {} }, { signIn: undefined }, { mail: null }]) {
      await openAdmin(options);
      expect((await send('/sign-in/emailLink', '', { email: 'editor@example.com' })).status).toBe(
        404,
      );
    }
    expect(waitingWork).toEqual([]);
  });

  it('has its field on the sign-in screen, and speaks of buttons only when there are some', async () => {
    const google = {
      clientId: 'status-admin',
      clientSecret: 'a secret of the test',
      domain: 'example.com',
      newMembers: NewMemberRole.viewer,
    };
    const readPages = async (): Promise<string[]> => {
      const answers = [
        await send('/sign-in'),
        await send('/sign-in/emailLink', '', { email: 'nobody@example.com' }),
      ];
      return Promise.all(answers.map((answer) => answer.text()));
    };
    await runSql(
      "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme status', 'UTC', '{}', 'k')",
    );

    const [aloneScreen = '', aloneAnswer = ''] = await readPages();
    expect(aloneScreen).toContain('>Get a link by email</label>');
    expect(aloneScreen).toContain('<details><summary>');
    expect(aloneAnswer).toContain('<title>Check your mail | Acme status admin</title>');
    expect(aloneAnswer).not.toContain('one of the buttons');

    await openAdmin({ signIn: { google, emailLink: true } });
    const [screen = '', answer = ''] = await readPages();
    expect(screen).toMatch(/Continue with Google.*>Or get a link by email<\/label>.*<details>/s);
    expect(answer).toContain('Try your button, or ask an owner.');
  });

  it('sends a short mail that names the page, and keeps the token out of the database', async () => {
    await runSql(
      "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme status', 'UTC', '{}', 'k')",
    );
    await askForLink(' Editor@Example.com ');
    const path = readLinkPath();

    expect(mails).toEqual([
      {
        to: 'editor@example.com',
        subject: 'Sign in to Acme status',
        text: `Someone asked for a link to sign in to the admin of Acme status:

${adminOrigin}${path}

It works once, for 15 minutes, in the browser that asked for it.

If it was not you, ignore this mail. Nobody was signed in.
`,
      },
    ]);
    expect(path).toMatch(/^\/sign-in\/link\/[\w-]{43}$/);
    expect(JSON.stringify(await readRows('signInAttempt'))).not.toContain(path.split('/').at(-1));
  });

  it('sends nothing to somebody who is disabled or signs in with a provider', async () => {
    await runSql("UPDATE member SET disabledAt = 1 WHERE id = 'viewer'");
    await runSql("INSERT INTO memberIdentity VALUES ('https://accounts.google.com', '1', 'owner')");
    await askForLink('viewer@example.com');
    await askForLink('owner@example.com');

    expect(mails).toEqual([]);
    expect(reports).toEqual([]);
  });

  it('lets nobody in who was disabled, or came in with a provider, since the mail', async () => {
    const cookie = await askForLink();
    const first = readLinkPath();
    await askForLink('editor@example.com', cookie);
    const second = readLinkPath();

    await runSql("UPDATE member SET disabledAt = 1 WHERE id = 'editor'");
    expect((await send(first, cookie, {})).status).toBe(404);
    await runSql("UPDATE member SET disabledAt = NULL WHERE id = 'editor'");
    await runSql(
      "INSERT INTO memberIdentity VALUES ('https://accounts.google.com', '1', 'editor')",
    );
    expect((await send(second, cookie, {})).status).toBe(404);
    expect(await readRows('session')).toEqual([]);
  });

  it('is a way to sign in from its first use on, beside a provider that is added later', async () => {
    const cookie = await askForLink();
    await send(readLinkPath(), cookie, {});
    expect(await readRows('memberIdentity')).toEqual([
      { issuer: 'emailLink', subject: 'editor', memberId: 'editor' },
    ]);

    await runSql(
      "INSERT INTO memberIdentity VALUES ('https://accounts.google.com', '1', 'editor')",
    );
    await askForLink('editor@example.com', cookie);
    expect((await send(readLinkPath(), cookie, {})).status).toBe(303);
  });

  it('reports a mail that the provider refused, and a failure, without the address', async () => {
    outcome = { verdict: StatusMailVerdict.never, reason: '550 no such mailbox' };
    await askForLink();
    await send('/sign-in/emailLink', '', { email: 'editor@example.com' });
    vi.spyOn(access.server.store.reader, 'readAll').mockRejectedValueOnce(
      new TypeError('editor@example.com'),
    );
    await finishWork();

    expect(reports).toEqual([
      'A sign-in mail was not sent: 550 no such mailbox',
      expect.stringMatching(/^A sign-in mail was not sent: TypeError at .+\.ts:\d+\)?$/),
    ]);
  });
});
