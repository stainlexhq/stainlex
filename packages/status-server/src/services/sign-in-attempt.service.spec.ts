import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IStartedSignIn } from '../interfaces/i-started-sign-in.js';
import { adminUrl, secretSource, SignInWorld } from '../test-support/sign-in-world.spec-support.js';
import { SignInAttemptService } from './sign-in-attempt.service.js';

const over = { code: 'signInRefused', refusal: 'attemptOver' };

let world: SignInWorld;
let attempts: SignInAttemptService;

beforeEach(async () => {
  world = await SignInWorld.open();
  attempts = new SignInAttemptService(world.store, secretSource, world.clock, adminUrl);
});

afterEach(async () => {
  await world.close();
});

/** @returns the request a browser comes back with; its host is what a stranger could write. */
function comeBack(
  { attempt, cookie }: IStartedSignIn,
  query = `code=code&state=${attempt.token}`,
): Request {
  const [pair = ''] = cookie.split(';');
  return new Request(`http://evil.example/sign-in/google/return?${query}`, {
    headers: { Cookie: `theme=dark; ${pair}` },
  });
}

describe('SignInAttemptService (F50, task 1756)', () => {
  it('refuses a replayed state and another browser', async () => {
    const mine = await attempts.start('google', null);
    const theirs = await attempts.start('google', null);
    const inTheirBrowser = comeBack({ ...mine, cookie: theirs.cookie });
    const inNewBrowser = comeBack({ ...mine, cookie: '' });

    await expect(attempts.take(inTheirBrowser, 'google')).rejects.toMatchObject(over);
    await expect(attempts.take(inNewBrowser, 'google')).rejects.toMatchObject(over);
    // Neither has used it up.
    await expect(attempts.take(comeBack(mine), 'google')).resolves.toEqual({
      attempt: mine.attempt,
      memberId: null,
      returnPath: null,
    });
    await expect(attempts.take(comeBack(mine), 'google')).rejects.toMatchObject(over);
  });

  it('gives one attempt to one of two answers at the same moment', async () => {
    const started = await attempts.start('google', null);
    const other = new SignInAttemptService(world.secondStore, secretSource, world.clock, adminUrl);

    const answers = await Promise.allSettled([
      attempts.take(comeBack(started), 'google'),
      other.take(comeBack(started), 'google'),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('refuses an attempt after ten minutes, and deletes it at the next start', async () => {
    const started = await attempts.start('google', null);

    world.clock.nowMs += 10 * 60 * 1000;

    await expect(attempts.take(comeBack(started), 'google')).rejects.toMatchObject(over);
    await attempts.start('google', null);
    expect(await world.readTable('signInAttempt')).toHaveLength(1);
  });

  it('refuses an attempt of another method', async () => {
    const started = await attempts.start('google', null);

    await expect(attempts.take(comeBack(started), 'oidc')).rejects.toMatchObject(over);
  });

  it('refuses a made-up state, none and two', async () => {
    const started = await attempts.start('google', null);

    for (const query of ['state=made-up', '', `state=${started.attempt.token}&state=x`]) {
      const request = comeBack(started, query);
      await expect(attempts.take(request, 'google'), query).rejects.toMatchObject(over);
    }
  });

  it('builds the return address from adminUrl, not from Host', async () => {
    const started = await attempts.start('google', null);
    const { attempt } = await attempts.take(comeBack(started), 'google');

    expect(started.attempt.returnAddress).toBe('https://admin.example.com/sign-in/google/return');
    expect(attempt.returnAddress).toBe('https://admin.example.com/sign-in/google/return');
  });

  it('keeps who adds a way to sign in', async () => {
    const started = await attempts.start('google', 'anna');

    await expect(attempts.take(comeBack(started), 'google')).resolves.toMatchObject({
      memberId: 'anna',
    });
  });

  it('stores only hashes of the state and the browser secret, whose cookie no script reads', async () => {
    const { attempt, cookie } = await attempts.start('google', null);
    const stored = JSON.stringify(await world.readTable('signInAttempt'));
    const browserSecret = /^__Host-sign-in=([\w-]{43});/.exec(cookie)?.[1] ?? 'none';

    expect(cookie).toBe(
      `__Host-sign-in=${browserSecret}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`,
    );
    expect(stored).not.toContain(attempt.token);
    expect(stored).not.toContain(browserSecret);
    expect(new Set([attempt.token, attempt.nonce, attempt.codeVerifier]).size).toBe(3);
  });
});
