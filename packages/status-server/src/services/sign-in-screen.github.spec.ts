import { NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  AdminAccess,
  adminOrigin,
  type ITestServer,
} from '../test-support/admin-access.spec-support.js';
import { FakeGithub, githubApp } from '../test-support/fake-github.spec-support.js';

const organisationPath = '/user/memberships/orgs/acme-example';

let access: AdminAccess;
let github: FakeGithub;
let reports: string[];
let send: ITestServer['send'];

beforeEach(async () => {
  access = await AdminAccess.open();
  github = new FakeGithub();
  github.answers.set(organisationPath, { body: { state: 'active', role: 'member' } });
  reports = [];
  send = await access.openAdmin({
    signIn: {
      github: { ...githubApp, organisation: 'acme-example', newMembers: NewMemberRole.reader },
    },
    fetchFromProvider: github.fetch,
    reportFailure: (line) => {
      reports.push(line);
    },
  });
});

afterEach(async () => {
  await access.close();
});

/** @returns the cookie of an answer, as the browser sends it back. */
function readCookie(answer: Response): string {
  return answer.headers.get('Set-Cookie')?.split(';')[0] ?? '';
}

/** Signs in as a browser does: the button, GitHub's page, and the way back that another site began. */
async function signIn(): Promise<Response> {
  const leaving = await send({ method: 'POST', path: '/sign-in/github' });
  const address = /content="0;url=([^"]+)"/.exec(await leaving.text())?.[1] ?? '';
  const back = new URL(github.authorize(address.replaceAll('&amp;', '&')));
  expect(back.origin).toBe(adminOrigin);
  return send({
    path: `${back.pathname}${back.search}`,
    cookie: readCookie(leaving),
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
}

function countRows(table: string): Promise<object[]> {
  return access.server.store.reader.readAll({ sql: `SELECT * FROM ${table}`, values: [] });
}

describe('SignInScreenService with GitHub (F50, task 1757)', () => {
  it('has a button that leads to GitHub', async () => {
    expect(await (await send({ path: '/sign-in' })).text()).toMatch(
      /formaction="\/sign-in\/github"><svg .*<\/svg>Continue with GitHub</,
    );
    expect(await (await send({ method: 'POST', path: '/sign-in/github' })).text()).toContain(
      'href="https://github.com/login/oauth/authorize?',
    );
  });

  it('signs in an added person with the role that an owner gave them', async () => {
    const members = await countRows('member');
    github.answers.set('/user/emails', {
      body: [{ email: 'editor@example.com', primary: true, verified: true }],
    });
    const answer = await signIn();

    expect([answer.status, answer.headers.get('Location')]).toEqual([303, '/']);
    expect(await access.readMember(readCookie(answer))).toMatchObject({
      id: 'editor',
      role: 'editor',
    });
    expect(await countRows('member')).toHaveLength(members.length);
    expect(reports).toEqual([]);
  });

  it('signs in a member of the organisation as a new person', async () => {
    const answer = await signIn();

    expect(answer.status).toBe(303);
    expect(await access.readMember(readCookie(answer))).toMatchObject({
      name: 'Anna',
      role: 'reader',
    });
    expect(await countRows('memberIdentity')).toEqual([
      expect.objectContaining({ issuer: 'https://github.com/login/oauth', subject: '1001' }),
    ]);
  });

  it('refuses somebody who is not a member, and makes no session and no person', async () => {
    const members = await countRows('member');
    github.answers.delete(organisationPath);
    const answer = await signIn();

    expect(answer.status).toBe(403);
    expect(await answer.text()).toContain('<form action="/sign-in">');
    expect(await countRows('session')).toEqual([]);
    expect(await countRows('member')).toEqual(members);
    expect(reports).toEqual([]);
  });

  it('shows that the organisation must own the app when GitHub blocks it', async () => {
    github.answers.set(organisationPath, { status: 403, body: { message: 'Blocked' } });
    const answer = await signIn();

    expect(answer.status).toBe(500);
    expect(await answer.text()).toContain('The organisation itself must own the app');
    expect(await countRows('session')).toEqual([]);
    expect(reports).toEqual(['Sign-in with github failed: Status/SignInMethodInvalid']);
  });
});
