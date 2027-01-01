import { NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import {
  AdminAccess,
  adminOrigin,
  type ITestServer,
} from '../test-support/admin-access.spec-support.js';
import { FakeIssuer, testClient } from '../test-support/fake-issuer.spec-support.js';
import { ScreenBrowser, testPage } from '../test-support/screen-browser.spec-support.js';
import { resolveReturnPath } from './return-path.function.js';

describe('resolveReturnPath (F50, task 1759)', () => {
  it('takes a path of our own admin', () => {
    for (const path of ['/incidents/abc123', '/people?person=abc&done=added', '/log?at=10:00']) {
      expect(resolveReturnPath(path)).toBe(path);
    }
    expect(resolveReturnPath('/incidents/../people')).toBe('/people');
  });

  it.each([
    ...['https://evil.example', '//evil.example', String.raw`/\evil.example`, 'evil.example'],
    ...[
      String.raw`\\evil.example`,
      'mailto:a@evil.example',
      '/\t/evil.example',
      '\t//evil.example',
    ],
    ...['/\n/evil.example', ' /people', '/.//evil.example', '/x/..//evil.example', '/a;b', '/a,b'],
    ...['/people\r\nSet-Cookie: a=b', '/people#x', '/%2e//evil.example', `/${'a'.repeat(500)}`],
    ...['', '/', '/sign-in', '/sign-in?returnTo=/people', '/x/../sign-in/link/abc', '/sign-out'],
  ])('goes to Home instead of %j', (path) => {
    expect(resolveReturnPath(path)).toBeNull();
  });

  it('leaves no address that a browser reads as another host', () => {
    const pieces = ['/', '\\', '.', '%2f', '%5c', '\t', '@', ':', 'evil.example', '?', '..'];
    const paths = pieces.flatMap((first) =>
      pieces.flatMap((second) => pieces.map((third) => `/${first}${second}${third}`)),
    );

    for (const path of paths) {
      expect(new URL(resolveReturnPath(path) ?? '/', adminOrigin).origin).toBe(adminOrigin);
    }
  });
});

describe('the page a person wanted before the sign-in (F50, task 1759)', () => {
  const wanted = '/people?person=viewer';
  let access: AdminAccess;
  let issuer: FakeIssuer;
  let send: ITestServer['send'];

  beforeEach(async () => {
    access = await AdminAccess.open();
    await access.server.database.writeBatch([testPage]);
    issuer = await FakeIssuer.open('https://accounts.google.com');
    issuer.faults = { claims: { hd: 'example.com', email: 'x@example.com', email_verified: true } };
    const google = {
      clientId: testClient.id,
      clientSecret: testClient.secret,
      newMembers: NewMemberRole.viewer,
      domain: 'example.com',
    };
    send = await access.openAdmin({ signIn: { google }, fetchFromProvider: issuer.fetch });
  });

  afterEach(async () => {
    await Promise.all([access.close(), issuer.close()]);
  });

  /** @returns the value of the hidden field with which a page carries the address on. */
  function readReturnTo(html: string): string {
    return /name="returnTo" value="([^"]*)"/.exec(html)?.[1] ?? '';
  }

  /** @returns the cookies of an answer, as the browser sends them back. */
  function readCookies(answer: Response): string {
    const cookies = answer.headers.getSetCookie().map((cookie) => cookie.split(';')[0] ?? '');
    return cookies.join('; ');
  }

  /** Signs in with Google from a sign-in screen that has this address to return to. */
  async function signInWithGoogle(
    returnTo: string | null,
    happenMeanwhile: () => Promise<void> = () => Promise.resolve(),
  ): Promise<string | null> {
    const answer = await send({
      method: 'POST',
      path: '/sign-in/google',
      ...(returnTo === null ? { cookie: `__Host-return-to=${wanted}` } : { form: { returnTo } }),
    });
    const address = /content="0;url=([^"]+)"/.exec(await answer.text())?.[1] ?? '';
    const back = new URL(issuer.authorize(address.replaceAll('&amp;', '&')));
    await happenMeanwhile();
    const last = await send({
      path: `${back.pathname}${back.search}`,
      cookie: readCookies(answer),
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    return last.headers.get('Location');
  }

  it('comes back to it through a provider', async () => {
    const returnTo = readReturnTo(await (await send({ path: wanted })).text());
    const screen = await send({ path: `/sign-in?returnTo=${encodeURIComponent(returnTo)}` });

    expect(returnTo).toBe(wanted);
    expect(readReturnTo(await screen.text())).toBe(wanted);
    expect(await signInWithGoogle(wanted)).toBe(wanted);
    // The page that names the right provider has a button without the field.
    expect(await signInWithGoogle(null)).toBe(wanted);
  });

  it('goes to Home through a provider when the address is not ours', async () => {
    expect(await signInWithGoogle('https://evil.example/')).toBe('/');
    expect(await signInWithGoogle('//evil.example/')).toBe('/');
    const screen = await send({ path: '/sign-in?returnTo=%2F%2Fevil.example' });
    expect(await screen.text()).not.toContain('evil.example');
    expect(screen.headers.get('Set-Cookie')).toBeNull();
  });

  it('believes a path in the database no more than one in a form', async () => {
    const path = await signInWithGoogle(wanted, () =>
      access.server.database
        .writeBatch([{ sql: "UPDATE signInAttempt SET returnTo = '//evil.example'", values: [] }])
        .then(() => undefined),
    );

    expect(path).toBe('/');
  });

  it('comes back to it through the link of the host, in the same browser and once', async () => {
    const links = access.buildServerModule().createSignInLinkService(access.server.store);
    const useLink = async (cookie: string): Promise<Response> => {
      const link = await links.createLink({ email: 'owner@example.com', adminUrl: adminOrigin });
      return send({ method: 'POST', path: new URL(link.address).pathname, cookie });
    };
    const screen = await send({ path: `/sign-in?returnTo=${encodeURIComponent(wanted)}` });

    const answer = await useLink(readCookies(screen));

    expect(answer.headers.get('Location')).toBe(wanted);
    expect(answer.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-session=[\w-]{43};/),
      expect.stringMatching(/^__Host-known-browser=/),
      expect.stringMatching(/^__Host-return-to=;.*Max-Age=0$/),
    ]);
    expect((await useLink('')).headers.get('Location')).toBe('/');
    expect((await useLink('__Host-return-to=//evil.example')).headers.get('Location')).toBe('/');
  });

  it('leaves a form that needed a new sign-in where it is, and leads the new tab back to it', async () => {
    const browser = new ScreenBrowser(send, await access.signIn('owner'));
    await browser.open('/people');
    access.clock.advance(sessionRules.recentSignInMs);
    const refusal = await (await browser.submit('/people', { action: 'add' })).text();

    expect(refusal).toContain('href="/sign-in?returnTo=%2Fsigned-in"');
    expect(refusal).toContain('action="/people"');
    // Nobody can open the address that signs out, so there is nothing to come back to.
    expect(readReturnTo(await (await send({ method: 'POST', path: '/sign-out' })).text())).toBe('');
  });
});
