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
import { until } from '../test-support/tick-world.spec-support.js';
import { GithubSignInMethod } from './github.sign-in-method.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';

const organisationConfig: IGithubSignInConfig = {
  ...githubApp,
  organisation: 'acme-example',
  newMembers: NewMemberRole.viewer,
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

/** @returns the service that finds the person of a sign-in. */
function createMatches({ store, clock }: SignInWorld): MemberMatchService {
  return new MemberMatchService(store, new MemberService(store.reader, random), clock, random);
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
      email: 'anna@example.com',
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
    await expect(signIn(teamConfig)).rejects.toMatchObject({ refusal: 'membershipNotShown' });

    github.answers.set(teamPath, { body: activeMember });
    await expect(signIn(teamConfig)).resolves.toMatchObject({ subject: '1001' });
  });

  it('tells whom GitHub does not show as a member what the reasons can be', async () => {
    github.answers.delete(organisationPath);

    for (const config of [organisationConfig, teamConfig]) {
      await expect(signIn(config)).rejects.toMatchObject({
        code: 'signInRefused',
        refusal: 'membershipNotShown',
        message: expect.stringMatching(
          /not in .*, or it has not allowed this app.*owner/,
        ) as string,
      });
    }
  });

  it('refuses a billing manager and an answer that does not say', async () => {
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
      const matches = createMatches(world);
      const before = await matches.match(await signIn(), NewMemberRole.viewer);
      github.answers.set('/user', { body: { id: 1001, login: 'anna-new', name: 'Anna New' } });
      const after = await matches.match(await signIn(), NewMemberRole.viewer);
      // Somebody else takes the name that is free now.
      github.answers.set('/user', { body: { id: 2002, login: 'anna-example', name: 'Anna' } });
      github.answers.set('/user/emails', { body: [] });
      const other = await matches.match(await signIn(), NewMemberRole.viewer);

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

describe('GithubSignInMethod and the email address (F50, task 1757)', () => {
  it('recognises an added person by a verified primary email', async () => {
    const world = await SignInWorld.open();
    try {
      await world.addMember({ id: 'anna', email: 'anna@example.com', role: 'editor' });
      const memberId = await createMatches(world).match(await signIn(), NewMemberRole.viewer);

      expect(memberId).toBe('anna');
      expect(await world.readTable('member')).toHaveLength(1);
    } finally {
      await world.close();
    }
  });

  it('does not use an unverified or a secondary email', async () => {
    const email = 'boss@example.com';
    const lists = [
      [{ email, primary: true, verified: false }],
      [{ email, primary: true, verified: 'true' }],
      [{ email, primary: true }],
      [
        { email, primary: false, verified: true },
        { email: 'other@example.com', primary: true, verified: false },
      ],
      [],
    ];

    for (const body of lists) {
      github.answers.set('/user/emails', { body });
      await expect(signIn(), JSON.stringify(body)).resolves.toMatchObject({ email: null });
    }
  });

  it('says that GitHub is unavailable when the emails cannot be read', async () => {
    const answers = [
      { status: 403, body: {} },
      { status: 500, body: '<html>' },
      { body: '<html>' },
      { body: {} },
      { body: 'null' },
    ];
    for (const answer of answers) {
      github.answers.set('/user/emails', answer);
      await expect(signIn(), JSON.stringify(answer)).rejects.toMatchObject(unavailable);
    }

    const { fetch } = github;
    const method = new GithubSignInMethod(organisationConfig, (address, options) =>
      address.includes('/user/emails')
        ? Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))
        : fetch(address, options),
    );
    const answer = github.authorize(await method.start(attempt));
    await expect(method.finish(attempt, answer)).rejects.toMatchObject({
      ...unavailable,
      detail: 'OAUTH_TIMEOUT',
    });
  });
});

describe('GithubSignInMethod and the calls to GitHub (F50, task 1757)', () => {
  it('sends the browser off with PKCE, the state and two scopes, and asks GitHub nothing', async () => {
    const { origin, pathname, searchParams } = new URL(await createMethod().start(attempt));
    const { code_challenge: challenge, ...others } = Object.fromEntries(searchParams);

    expect(`${origin}${pathname}`).toBe('https://github.com/login/oauth/authorize');
    expect(challenge).toMatch(/^[\w-]{43}$/);
    expect(others).toEqual({
      client_id: githubApp.clientId,
      code_challenge_method: 'S256',
      redirect_uri: attempt.returnAddress,
      response_type: 'code',
      scope: 'read:org user:email',
      state: attempt.token,
    });
    expect(github.calls).toEqual([]);
  });

  it('makes four calls, each with a time limit', async () => {
    await signIn();

    expect(github.calls.map(({ line }) => line)).toEqual([
      'POST https://github.com/login/oauth/access_token',
      'GET https://api.github.com/user',
      'GET https://api.github.com/user/emails?per_page=100',
      `GET https://api.github.com${organisationPath}`,
    ]);
    expect(github.calls.every(({ options }) => options.signal instanceof AbortSignal)).toBe(true);
  });

  it('asks at once what does not need the login', async () => {
    const { fetch, calls } = github;
    // Who came back is told only after the other two questions are there. One after the other, this would never end.
    const method = new GithubSignInMethod(organisationConfig, async (address, options) => {
      const answer = await fetch(address, options);
      if (address.endsWith('/user')) {
        await until(() => calls.length === 4);
      }
      return answer;
    });
    const answer = github.authorize(await method.start(attempt));

    await expect(method.finish(attempt, answer)).resolves.toMatchObject({ subject: '1001' });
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

  it('says which permission a person did not give', async () => {
    for (const [scope, refusal, detail] of [
      ['', 'membershipHidden', 'missing_read_org'],
      ['user:email', 'membershipHidden', 'missing_read_org'],
      ['read:org', 'emailHidden', 'missing_user_email'],
      ['read:org,user:follow,read:user', 'emailHidden', 'missing_user_email'],
    ] as const) {
      github.grantedScope = scope;
      await expect(signIn(), scope).rejects.toMatchObject({ refusal, detail });
    }
    // GitHub leaves out a scope that another one includes.
    github.grantedScope = 'read:org,user';
    await expect(signIn()).resolves.toMatchObject({ email: 'anna@example.com' });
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
