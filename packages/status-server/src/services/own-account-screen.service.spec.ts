import { NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import { AdminAccess, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { FakeIssuer, testClient } from '../test-support/fake-issuer.spec-support.js';
import { ScreenBrowser, testPage } from '../test-support/screen-browser.spec-support.js';

const google = {
  clientId: testClient.id,
  clientSecret: testClient.secret,
  newMembers: NewMemberRole.reader,
  domain: 'example.com',
};

let access: AdminAccess;
let issuer: FakeIssuer;
let send: ITestServer['send'];
let browser: ScreenBrowser;

beforeEach(async () => {
  access = await AdminAccess.open();
  await access.server.database.writeBatch([testPage]);
  issuer = await FakeIssuer.open('https://accounts.google.com');
  issuer.faults = { claims: { hd: 'example.com', email: 'x@example.com', email_verified: true } };
  send = await access.openAdmin({ signIn: { google }, fetchFromProvider: issuer.fetch });
  browser = new ScreenBrowser(send, await access.signIn('editor'));
  await browser.open('/me');
});

afterEach(async () => {
  await Promise.all([access.close(), issuer.close()]);
});

function listIdentities(): Promise<object[]> {
  return access.server.store.reader.readAll({
    sql: 'SELECT memberId, subject FROM memberIdentity',
    values: [],
  });
}

/** Presses the button that adds Google, says yes there, and comes back with whoever is signed in by then. */
async function addGoogle(sessionCookie: string): Promise<Response> {
  const answer = await browser.submit('/me', { method: 'google' });
  const attemptCookie = answer.headers.get('Set-Cookie')?.split(';')[0] ?? '';
  const address = /content="0;url=([^"]+)"/.exec(await answer.text())?.[1] ?? '';
  const back = new URL(issuer.authorize(address.replaceAll('&amp;', '&')));
  return send({
    path: `${back.pathname}${back.search}`,
    cookie: `${attemptCookie}; ${sessionCookie}`,
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
}

describe('OwnAccountScreenService (F50, task 1759)', () => {
  it('shows everybody their own account', async () => {
    expect(browser.html).toContain('editor@example.com');
    expect(browser.html).toContain('Ways to sign in');
    expect(browser.html).toContain('<button class="button button-secondary button-small">Add');
    expect((await send({ path: '/me' })).status).toBe(401);
  });

  it('adds a second method only while signed in', async () => {
    const formOfNobody = { method: 'POST', path: '/me', form: { method: 'google' } };
    expect((await send(formOfNobody)).status).toBe(401);
    for (const cookie of ['', await access.signIn('reader')]) {
      expect((await addGoogle(cookie)).status).toBe(400);
    }
    expect(await listIdentities()).toEqual([]);

    const answer = await addGoogle(browser.cookie);

    expect(answer.status).toBe(303);
    expect(await listIdentities()).toEqual([{ memberId: 'editor', subject: 'subject-1' }]);
    const html = await browser.open(answer.headers.get('Location') ?? '');
    expect(html).toContain('Added.');
    expect(html).not.toContain('button-small">Add');
  });

  it('leads back to the account when the sign-in belongs to somebody else', async () => {
    await access.server.database.writeBatch([
      {
        sql: "INSERT INTO memberIdentity VALUES ('https://accounts.google.com', 'subject-1', 'reader')",
        values: [],
      },
    ]);

    const answer = await addGoogle(browser.cookie);

    expect(answer.status).toBe(403);
    expect(await answer.text()).toContain('<form action="/me">');
  });

  it('adds nothing with a sign-in that is older than an hour', async () => {
    access.clock.advance(sessionRules.recentSignInMs);

    expect((await browser.submit('/me', { method: 'google' })).status).toBe(401);
    expect(await browser.open('/me')).toContain('href="/sign-in?returnTo=%2Fme"');
    expect(browser.html).not.toContain('name="method"');
  });

  it('changes what a person is called, also a day after the sign-in, and says so in the log', async () => {
    access.clock.advance(sessionRules.recentSignInMs);
    await browser.open('/me');
    const refused = await browser.submit('/me', { action: 'rename', name: '' });
    expect(refused.status).toBe(422);
    expect(browser.html).toMatch(/id="name"[^>]* autocomplete="name"/);

    const answer = await browser.submit('/me', { action: 'rename', name: 'Edda Torp' });

    const html = await browser.open(answer.headers.get('Location') ?? '');
    expect(html).toContain('Everybody sees your new name');
    expect(html).toContain('<dd>Edda Torp</dd>');
    expect(await browser.open('/log')).toContain('changed their own name (before: ');
  });

  it('knows no method that is not on', async () => {
    expect((await browser.submit('/me', { method: 'github' })).status).toBe(404);
  });
});
