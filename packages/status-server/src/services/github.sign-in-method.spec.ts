import { type IGithubSignInConfig, NewMemberRole } from '@stainlex/status';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { FakeGithub, githubApp, githubToken } from '../test-support/fake-github.spec-support.js';
import {
  adminUrl,
  random,
  secretSource,
  SignInWorld,
} from '../test-support/sign-in-world.spec-support.js';
import { GithubSignInMethod } from './github.sign-in-method.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';

const organisationConfig: IGithubSignInConfig = {
  ...githubApp,
  organisation: 'acme-example',
  newMembers: NewMemberRole.reader,
};
const teamConfig: IGithubSignInConfig = { ...organisationConfig, team: 'on-call' };
const organisationPath = '/user/memberships/orgs/acme-example';
const teamPath = '/orgs/acme-example/teams/on-call/memberships/anna-example';
const activeMember = { state: 'active', role: 'member' };
const notAllowed = { code: 'signInRefused', refusal: 'notAllowed' };
const notGenuine = { code: 'signInRefused', refusal: 'answerNotGenuine' };
const unavailable = { code: 'signInRefused', refusal: 'providerUnavailable' };

let github: FakeGithub;
let attempt: ISignInAttempt;

beforeEach(() => {
  github = new FakeGithub();
  github.answers.set(organisationPath, { body: activeMember });
  attempt = {
    token: secretSource.createSecret(),
    codeVerifier: secretSource.createSecret(),
    nonce: secretSource.createSecret(),
    returnAddress: `${adminUrl}/sign-in/github/return`,
    emailAddress: null,
  };
});

/** @returns the method under test, which can reach the fake GitHub and nothing else. */
function createMethod(config: IGithubSignInConfig = organisationConfig): GithubSignInMethod {
  return new GithubSignInMethod(config, github.fetch);
}

/** Signs in once, from the button to the identity. */
async function signIn(config?: IGithubSignInConfig): Promise<ISignInIdentity> {
  const method = createMethod(config);
  return method.finish(attempt, github.authorize(await method.start(attempt)));
}

describe('GithubSignInMethod and who may come in (F50, task 1757)', () => {
  it('signs in an active member of the organisation', async () => {
    await expect(signIn()).resolves.toEqual({
      issuer: 'https://github.com/login/oauth',
      subject: '1001',
      name: 'Anna',
      email: null,
    });
  });

  it('refuses a pending member', async () => {
    const pending = { body: { state: 'pending', role: 'member' } };
    github.answers.set(organisationPath, pending).set(teamPath, pending);

    await expect(signIn()).rejects.toMatchObject(notAllowed);
    await expect(signIn(teamConfig)).rejects.toMatchObject(notAllowed);
  });

  it('refuses a member of another team', async () => {
    // An active member of the organisation, whom GitHub does not find in this team.
    await expect(signIn(teamConfig)).rejects.toMatchObject(notAllowed);

    github.answers.set(teamPath, { body: activeMember });
    await expect(signIn(teamConfig)).resolves.toMatchObject({ subject: '1001' });
  });

  it('refuses a stranger, a billing manager and an answer that does not say', async () => {
    github.answers.delete(organisationPath);
    await expect(signIn()).rejects.toMatchObject(notAllowed);

    for (const body of [{ state: 'active', role: 'billing_manager' }, {}, [], 'null']) {
      github.answers.set(organisationPath, { body });
      await expect(signIn(), JSON.stringify(body)).rejects.toMatchObject(notAllowed);
    }
  });

  it('says that the organisation must own the app when GitHub blocks it', async () => {
    const blocked = { status: 403, body: { message: 'OAuth App access restrictions' } };
    github.answers.set(organisationPath, blocked).set(teamPath, blocked);

    for (const config of [organisationConfig, teamConfig]) {
      await expect(signIn(config)).rejects.toMatchObject({
        code: 'Status/SignInMethodInvalid',
        message: expect.stringMatching(
          /^signIn\.github\.organisation .*must own the app/,
        ) as string,
      });
    }
  });

  it('knows a person by the GitHub id after a rename', async () => {
    const world = await SignInWorld.open();
    try {
      const matches = new MemberMatchService(
        world.store,
        new MemberService(world.store.reader, random),
        world.clock,
        random,
      );
      const before = await matches.match(await signIn(), NewMemberRole.reader);
      github.answers.set('/user', { body: { id: 1001, login: 'anna-new', name: 'Anna New' } });
      const after = await matches.match(await signIn(), NewMemberRole.reader);
      // Somebody else takes the name that is free now.
      github.answers.set('/user', { body: { id: 2002, login: 'anna-example', name: 'Anna' } });
      const other = await matches.match(await signIn(), NewMemberRole.reader);

      expect(after).toBe(before);
      expect(other).not.toBe(before);
    } finally {
      await world.close();
    }
  });

  it('shows the login of a person without a name', async () => {
    github.answers.set('/user', { body: { id: 1001, login: 'anna-example', name: null } });

    await expect(signIn()).resolves.toMatchObject({ name: 'anna-example' });
  });

  it('refuses a person without a usable id', async () => {
    for (const id of [undefined, null, 0, -1, 1.5, '1001', 2 ** 53]) {
      github.answers.set('/user', { body: { id, login: 'anna-example', name: 'Anna' } });
      await expect(signIn(), String(id)).rejects.toMatchObject(notGenuine);
    }
  });

  it('refuses a setting that is not the name of an organisation or a team', () => {
    for (const organisation of ['', '..', 'acme/../other', 'https://github.com/acme', 'a b']) {
      expect(() => createMethod({ ...teamConfig, organisation }), organisation).toThrow(
        expect.objectContaining({ code: 'Status/SignInMethodInvalid' }),
      );
    }
    for (const team of ['', '..', 'On Call', 'acme/on-call']) {
      expect(() => createMethod({ ...teamConfig, team }), team).toThrow(
        expect.objectContaining({ code: 'Status/SignInMethodInvalid' }),
      );
    }
  });
});

describe('GithubSignInMethod and the calls to GitHub (F50, task 1757)', () => {
  it('sends the browser off with PKCE, the state and the one scope, and asks GitHub nothing', async () => {
    const { origin, pathname, searchParams } = new URL(await createMethod().start(attempt));
    const { code_challenge: challenge, ...others } = Object.fromEntries(searchParams);

    expect(`${origin}${pathname}`).toBe('https://github.com/login/oauth/authorize');
    expect(challenge).toMatch(/^[\w-]{43}$/);
    expect(others).toEqual({
      client_id: githubApp.clientId,
      code_challenge_method: 'S256',
      redirect_uri: attempt.returnAddress,
      response_type: 'code',
      scope: 'read:org',
      state: attempt.token,
    });
    expect(github.calls).toEqual([]);
  });

  it('makes three calls, each with a time limit', async () => {
    await signIn();

    expect(github.calls.map(({ line }) => line)).toEqual([
      'POST https://github.com/login/oauth/access_token',
      'GET https://api.github.com/user',
      `GET https://api.github.com${organisationPath}`,
    ]);
    expect(github.calls.every(({ options }) => options.signal instanceof AbortSignal)).toBe(true);
  });

  it('refuses another state, another browser and another issuer', async () => {
    const method = createMethod();
    const answer = github.authorize(await method.start(attempt));
    const other = { ...attempt, codeVerifier: secretSource.createSecret() };

    await expect(
      method.finish(attempt, answer.replace(attempt.token, 'made-up')),
    ).rejects.toMatchObject(notGenuine);
    await expect(
      method.finish(attempt, answer.replace('github.com', 'evil.example')),
    ).rejects.toMatchObject(notGenuine);
    expect(github.calls).toEqual([]);
    await expect(method.finish(other, answer)).rejects.toMatchObject({
      ...notGenuine,
      detail: 'bad_verification_code',
    });
  });

  it('takes only the query from the address that the browser came back to', async () => {
    const method = createMethod();
    const { search } = new URL(github.authorize(await method.start(attempt)));

    await expect(
      method.finish(attempt, `http://evil.example/anywhere${search}`),
    ).resolves.toMatchObject({ subject: '1001' });
  });

  it('tells a person who said no', async () => {
    const answer = `${attempt.returnAddress}?state=${attempt.token}&error=access_denied`;

    await expect(createMethod().finish(attempt, answer)).rejects.toMatchObject({
      refusal: 'cancelled',
    });
  });

  it('refuses a token that cannot show a membership', async () => {
    github.grantedScope = '';

    await expect(signIn()).rejects.toMatchObject({ ...notAllowed, detail: 'missing_read_org' });
  });

  it('says that GitHub is unavailable when it is down, slow, busy or sends too much', async () => {
    github.failure = new TypeError('fetch failed');
    await expect(signIn()).rejects.toMatchObject(unavailable);
    github.failure = new DOMException('The operation timed out.', 'TimeoutError');
    await expect(signIn()).rejects.toMatchObject({ ...unavailable, detail: 'OAUTH_TIMEOUT' });
    github.failure = null;

    const busy = { 'x-ratelimit-remaining': '0' };
    const answers = [
      { status: 500, body: '<html>' },
      { status: 429, body: {} },
      { status: 403, headers: busy, body: {} },
      { status: 403, body: { message: 'You have exceeded a secondary rate limit.' } },
      { body: { ...activeMember, padding: 'a'.repeat(300 * 1024) } },
    ];
    for (const [index, answer] of answers.entries()) {
      github.answers.set(organisationPath, answer);
      await expect(signIn(), `answer ${String(index)}`).rejects.toMatchObject(unavailable);
    }
  });

  it('names a wrong app secret by its code, and carries no token in an error', async () => {
    await expect(signIn({ ...organisationConfig, clientSecret: 'old' })).rejects.toMatchObject({
      ...notGenuine,
      detail: 'incorrect_client_credentials',
    });

    const answers = [
      { status: 403, body: { message: githubToken } },
      { status: 500, body: githubToken },
      { body: githubToken },
      { status: 401, headers: { 'WWW-Authenticate': `Bearer realm="${githubToken}"` }, body: {} },
    ];
    for (const answer of answers) {
      github.answers.set(organisationPath, answer);
      const error: unknown = await signIn().catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toHaveProperty('cause');
      expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain(githubToken);
    }
  });
});
