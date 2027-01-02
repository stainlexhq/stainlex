import { NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import { createSignInProviders } from '../sign-in-providers.module.js';
import {
  AdminAccess,
  adminOrigin,
  type ITestServer,
} from '../test-support/admin-access.spec-support.js';
import { FakeIssuer, testClient } from '../test-support/fake-issuer.spec-support.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';
import { ProviderSignInService } from './provider-sign-in.service.js';
import { SignInAttemptService } from './sign-in-attempt.service.js';
import { WebCryptoSecretSource } from './web-crypto.secret-source.js';

const app = {
  clientId: testClient.id,
  clientSecret: testClient.secret,
  newMembers: NewMemberRole.viewer,
};
const signIn = {
  google: { ...app, domain: 'example.com' },
  oidc: { ...app, name: 'Okta', issuer: 'https://acme.okta.example.com/' },
};
const anna = { hd: 'example.com', email: 'anna@example.com', email_verified: true, name: 'Anna' };

let access: AdminAccess;
let google: FakeIssuer;
let okta: FakeIssuer;
let reports: string[];
let send: ITestServer['send'];

/** The calls of the admin to its providers, each to the fake one that plays it. */
const fetchFromProvider: IAdminHandlerOptions['fetchFromProvider'] = (address, options) =>
  (new URL(address).origin === 'https://accounts.google.com' ? google : okta).fetch(
    address,
    options,
  );

/** Starts the admin over the database, with these settings. */
async function openAdmin(options: Partial<IAdminHandlerOptions> = {}): Promise<void> {
  send = await access.openAdmin({
    signIn,
    fetchFromProvider,
    reportFailure: (line) => {
      reports.push(line);
    },
    ...options,
  });
}

beforeEach(async () => {
  access = await AdminAccess.open();
  google = await FakeIssuer.open('https://accounts.google.com');
  okta = await FakeIssuer.open('https://acme.okta.example.com');
  google.faults = { claims: anna };
  reports = [];
  await openAdmin();
});

afterEach(async () => {
  await Promise.all([access.close(), google.close(), okta.close()]);
});

/** @returns the cookie of an answer, as the browser sends it back. */
function readCookie(answer: Response): string {
  return answer.headers.get('Set-Cookie')?.split(';')[0] ?? '';
}

/** Presses a provider's button, says yes there, and gives the way back that the browser is sent. */
async function visitProvider(method: string, issuer: FakeIssuer): Promise<[string, string]> {
  const answer = await send({ method: 'POST', path: `/sign-in/${method}` });
  const page = await answer.text();
  const address = /content="0;url=([^"]+)"/.exec(page)?.[1] ?? '';
  const back = new URL(issuer.authorize(address.replaceAll('&amp;', '&')));
  return [`${back.pathname}${back.search}`, readCookie(answer)];
}

/** Comes back from a provider, as a browser does: a visit that another site began. */
function comeBack(path: string, cookie: string, method = 'GET'): Promise<Response> {
  return send({ method, path, cookie, headers: { 'Sec-Fetch-Site': 'cross-site' } });
}

/** Signs in with a provider, from the button to the last answer. */
async function signInWith(method: string, issuer: FakeIssuer): Promise<Response> {
  const [path, cookie] = await visitProvider(method, issuer);
  return comeBack(path, cookie);
}

function countRows(table: string): Promise<object[]> {
  return access.server.store.reader.readAll({ sql: `SELECT * FROM ${table}`, values: [] });
}

describe('SignInScreenService (F50, task 1756)', () => {
  it('has a button for each provider that is on, and the way in without them', async () => {
    const page = await (await send({ path: '/sign-in' })).text();

    expect(
      [...page.matchAll(/formaction="([^"]+)".*?<\/svg>([^<]+)</g)].map(([, ...found]) => found),
    ).toEqual([
      ['/sign-in/google', 'Continue with Google'],
      ['/sign-in/oidc', 'Continue with Okta'],
    ]);
    expect(page).toContain('stainlex status sign-in-link --email');
    expect(page).toContain('<title>Sign in | Status page admin</title>');
  });

  it('has the name of the page, once there is one', async () => {
    await access.server.database.writeBatch([
      {
        sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme <1>', 'UTC', '{}', 'k')",
        values: [],
      },
    ]);

    expect(await (await send({ path: '/sign-in' })).text()).toContain(
      '<title>Sign in | Acme &lt;1&gt; admin</title>',
    );
  });

  it('answers the form with a page of ours that leads on, and not with a redirect', async () => {
    const answer = await send({ method: 'POST', path: '/sign-in/google' });
    const page = await answer.text();
    const address = /<a class="button" href="([^"]+)"/.exec(page)?.[1] ?? '';

    expect(answer.status).toBe(200);
    expect(answer.headers.get('Location')).toBeNull();
    expect(answer.headers.get('Cache-Control')).toBe('no-store');
    expect(answer.headers.get('Content-Security-Policy')).toContain("form-action 'self';");
    expect(address).toMatch(/^https:\/\/accounts\.google\.com\/authorize\?/);
    expect(page).toContain(`<meta http-equiv="refresh" content="0;url=${address}">`);
  });

  it('signs in a new person, and lets them open a screen', async () => {
    const answer = await signInWith('google', google);

    expect(answer.status).toBe(303);
    expect(answer.headers.get('Location')).toBe('/');
    expect(answer.headers.get('Set-Cookie')).toMatch(/^__Host-session=/);
    expect(await access.readMember(readCookie(answer))).toMatchObject({
      name: 'Anna',
      role: 'viewer',
    });
    expect(reports).toEqual([]);
  });

  it('refuses a replayed state and another browser', async () => {
    const [path, cookie] = await visitProvider('google', google);
    const [, otherCookie] = await visitProvider('google', google);

    expect((await comeBack(path, otherCookie)).status).toBe(400);
    expect((await comeBack(path, cookie)).status).toBe(303);
    const replay = await comeBack(path, cookie);
    expect(replay.status).toBe(400);
    expect(replay.headers.get('Set-Cookie')).toBeNull();
    expect(await replay.text()).toContain('This sign-in is over.');
    expect(await countRows('session')).toHaveLength(1);
  });

  it('uses nothing up for a HEAD on the return address', async () => {
    const [path, cookie] = await visitProvider('google', google);

    const head = await comeBack(path, cookie, 'HEAD');
    expect([head.status, head.headers.get('Set-Cookie')]).toEqual([200, null]);
    expect((await comeBack(path, cookie)).status).toBe(303);
  });

  it('tells a known person with which provider they have their account', async () => {
    await signInWith('google', google);
    okta.faults = { claims: { ...anna, sub: 'okta-1' } };
    const members = await countRows('member');
    const answer = await signInWith('oidc', okta);
    const page = await answer.text();

    expect(answer.status).toBe(403);
    expect(page).toContain('You already have an account');
    expect(page).toContain(
      'You came in with Okta. The email of that account is already used here, with Google.',
    );
    expect(page).toContain('<form method="post" action="/sign-in/google">');
    expect(await countRows('member')).toEqual(members);

    // The same the other way round, where `status.yml` has a slash that the provider has not.
    await access.server.database.writeBatch([
      { sql: 'UPDATE memberIdentity SET issuer = ?1', values: ['https://acme.okta.example.com'] },
    ]);
    expect(await (await signInWith('google', google)).text()).toContain('used here, with Okta.');
  });

  it('names the link by email to a person who signs in with one', async () => {
    await access.server.database.writeBatch([
      { sql: "UPDATE member SET email = 'anna@example.com' WHERE id = 'editor'", values: [] },
      { sql: "INSERT INTO memberIdentity VALUES ('emailLink', 'editor', 'editor')", values: [] },
    ]);
    const mailer = {
      send: (): Promise<never> => Promise.reject(new Error('No mail in this test')),
    };
    await openAdmin({
      signIn: { ...signIn, emailLink: true },
      mail: { mailer, runAfterAnswer: () => undefined },
    });
    const answer = await signInWith('google', google);
    const page = await answer.text();

    expect(answer.status).toBe(403);
    expect(page).toContain('is already used here, with a link by email.');
    expect(page).toContain('Get a link by email first. Then add Google');
    expect(page).toContain('<form action="/sign-in">');

    // The host has switched it off since, so that sign-in screen would not help.
    await openAdmin();
    const helpless = await (await signInWith('google', google)).text();
    expect(helpless).toContain('with a link by email, and that is switched off here now.');
    expect(helpless).toContain('stainlex status sign-in-link --email');
    expect(helpless).not.toContain('Get a link by email first');
  });

  it('says who can help when the provider of the account is switched off', async () => {
    await signInWith('google', google);
    okta.faults = { claims: { ...anna, sub: 'okta-1' } };
    await openAdmin({ signIn: { oidc: signIn.oidc } });
    const page = await (await signInWith('oidc', okta)).text();

    expect(page).toContain('with accounts.google.com, and that is switched off here now.');
    expect(page).toContain('stainlex status sign-in-link --email');
  });

  it('ends the session that the browser had before', async () => {
    const before = await access.signIn('editor');
    const [path, cookie] = await visitProvider('google', google);

    expect((await comeBack(path, `${cookie}; ${before}`)).status).toBe(303);
    expect((await access.server.send({ path: '/me', cookie: before })).status).toBe(401);
    expect(await countRows('session')).toHaveLength(1);
  });

  it('signs in from two tabs of one browser', async () => {
    const [firstPath, firstCookie] = await visitProvider('google', google);
    const answer = await send({ method: 'POST', path: '/sign-in/oidc', cookie: firstCookie });

    expect((await comeBack(firstPath, readCookie(answer))).status).toBe(303);
  });

  it('refuses a person of another domain on a page with a way back', async () => {
    google.faults = { claims: { ...anna, hd: 'evil.example' } };
    const answer = await signInWith('google', google);

    expect(answer.status).toBe(403);
    expect(await answer.text()).toContain('<form action="/sign-in">');
    expect(await countRows('session')).toEqual([]);
  });

  it('reports why a provider failed, with no address and no token', async () => {
    const [path, cookie] = await visitProvider('google', google);
    const state = new URL(path, adminOrigin).searchParams.get('state') ?? '';
    const refused = `/sign-in/google/return?error=access_denied&state=${state}`;
    const cancelled = await comeBack(refused, cookie);
    google.faults = { isDown: true };
    const down = await send({ method: 'POST', path: '/sign-in/google' });

    expect([cancelled.status, down.status]).toEqual([403, 500]);
    expect(await cancelled.text()).toContain('or your provider did not allow it');
    expect(await down.text()).toContain('The sign-in provider does not answer.');
    expect(reports).toEqual(['Sign-in with google failed: cancelled, access_denied']);
  });

  it('keeps an open session working with every provider down', async () => {
    const cookie = readCookie(await signInWith('google', google));
    google.faults = { isDown: true };
    okta.faults = { isDown: true };
    await openAdmin();

    expect((await access.readMember(cookie)).name).toBe('Anna');
    expect((await send({ path: '/sign-in' })).status).toBe(200);
  });

  it('leaves out a method that would let strangers in, and says so', async () => {
    const common = { ...app, tenantId: 'common' };
    await openAdmin({ signIn: { ...signIn, microsoft: common } });

    expect(reports).toEqual(['Sign-in with Microsoft is off: Status/SignInMethodInvalid']);
    expect(await (await send({ path: '/sign-in' })).text()).not.toContain('Microsoft');
    expect((await send({ method: 'POST', path: '/sign-in/microsoft' })).status).toBe(404);
  });

  it('shows what is wrong with a method that turns out to be set up wrongly', async () => {
    google.faults = { describedIssuer: 'https://evil.example' };
    const answer = await send({ method: 'POST', path: '/sign-in/google' });

    expect(answer.status).toBe(500);
    expect(await answer.text()).toContain('signIn.google leads to a provider that calls itself');
    expect(reports).toEqual(['Sign-in with google failed: Status/SignInMethodInvalid']);
  });

  it('offers to sign in where a screen needs it', async () => {
    const answer = await access.server.send({ path: '/me' });

    expect(answer.status).toBe(401);
    expect(await answer.text()).toContain('<form action="/sign-in">');
    expect((await send({ path: '/sign-in/google' })).headers.get('Location')).toBe('/sign-in');
  });
});

describe('ProviderSignInService, one more way to sign in (F50, task 1756)', () => {
  let signIns: ProviderSignInService;
  let provider: ISignInProvider;

  beforeEach(() => {
    const { store, sessions } = access.server;
    const { clock, random } = access.parts;
    const members = new MemberService(store.reader, random);
    signIns = new ProviderSignInService(
      new SignInAttemptService(store, new WebCryptoSecretSource(), clock, adminOrigin),
      new MemberMatchService(store, members, clock, random),
      sessions,
    );
    [provider] = createSignInProviders(
      { google: signIn.google },
      google.fetch,
      () => undefined,
    ) as [ISignInProvider];
  });

  /** Adds Google for the editor, and comes back with the session that the browser has by then. */
  async function addGoogle(sessionCookie: string): ReturnType<ProviderSignInService['finish']> {
    const { address, cookie } = await signIns.start(new Request(adminOrigin), provider, 'editor');
    const cookies = `${cookie.split(';')[0] ?? ''}; ${sessionCookie}`;
    return signIns.finish(
      provider,
      new Request(google.authorize(address), { headers: { Cookie: cookies } }),
    );
  }

  it('adds the method for the person whose session began it', async () => {
    await expect(addGoogle(await access.signIn('editor'))).resolves.toEqual({
      path: '/me?done=added',
      cookies: null,
    });
    expect(await countRows('memberIdentity')).toEqual([
      expect.objectContaining({ memberId: 'editor', subject: 'subject-1' }),
    ]);
  });

  it('adds nothing when somebody else is signed in by then, or nobody', async () => {
    for (const cookie of [await access.signIn('owner'), '']) {
      await expect(addGoogle(cookie)).rejects.toMatchObject({ refusal: 'attemptOver' });
    }
    expect(await countRows('memberIdentity')).toEqual([]);
  });
});
