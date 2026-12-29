import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  AdminAccess,
  adminOrigin,
  type ITestRequest,
} from '../test-support/admin-access.spec-support.js';

let access: AdminAccess;
let cookie: string;
let formToken: string;

beforeEach(async () => {
  access = await AdminAccess.open();
  cookie = await access.signIn('owner');
  ({ formToken } = await access.readMember(cookie));
});

afterEach(async () => {
  await access.close();
});

/** Posts a form that is right in all but the headers. */
async function postWith(
  headers: Record<string, string | null>,
  path = '/incidents/new',
): Promise<Response> {
  const form = { formToken, name: 'Slow', memberId: 'owner' };
  return access.server.send({ method: 'POST', path, cookie, form, headers });
}

describe('RequestForgeryGuardService (F50, task 1746)', () => {
  it('refuses a post from another origin', async () => {
    const origins = [
      'https://evil.example.com',
      'https://admin.example.com.evil.example',
      'https://admin.example.com:8443',
      'http://admin.example.com',
      'https://example.com',
      'null',
      '',
      `${adminOrigin}/`,
      `${adminOrigin}, https://evil.example.com`,
      null,
    ];

    for (const origin of origins) {
      const response = await postWith({ Origin: origin });
      expect(response.status, String(origin)).toBe(403);
      expect(await response.text()).toContain('did not come from an open page');
    }
    expect((await postWith({})).status).toBe(201);
  });

  it('refuses a post that the browser says comes from elsewhere, and takes one from an older browser', async () => {
    for (const site of ['cross-site', 'same-site', 'none', 'Same-Origin', 'later-word']) {
      expect((await postWith({ 'Sec-Fetch-Site': site })).status, site).toBe(403);
    }
    expect((await postWith({ 'Sec-Fetch-Site': null })).status).toBe(201);
  });

  it('refuses to start a session for another site', async () => {
    const headers = { Origin: 'https://evil.example.com', 'Sec-Fetch-Site': 'cross-site' };
    const response = await postWith(headers, '/sign-in/test');

    expect(response.status).toBe(403);
    expect(response.headers.has('Set-Cookie')).toBe(false);
  });

  it('refuses a post without the form token', async () => {
    const otherCookie = await access.signIn('owner');
    const { formToken: otherToken } = await access.readMember(otherCookie);
    const several = new URLSearchParams([
      ['formToken', formToken],
      ['formToken', formToken],
    ]);
    const forms: Array<ITestRequest['form']> = [
      undefined,
      { name: 'Slow' },
      { formToken: '' },
      { formToken: otherToken },
      { formToken: formToken.slice(1) },
      { formToken: `${formToken} ` },
      several,
    ];

    for (const [index, form] of forms.entries()) {
      const response = await access.server.send({
        method: 'POST',
        path: '/incidents/new',
        cookie,
        ...(form === undefined ? {} : { form }),
      });
      expect(response.status, `form ${String(index)}`).toBe(403);
    }
  });

  it('refuses the right token anywhere but in a form', async () => {
    const inJson = await postWith({ 'Content-Type': 'application/json' });
    const inPath = await access.server.send({
      method: 'POST',
      path: `/incidents/new?formToken=${formToken}`,
      cookie,
      form: { name: 'Slow' },
    });

    expect(inJson.status).toBe(403);
    expect(inPath.status).toBe(403);
  });

  it('leaves the whole form to the route', async () => {
    expect(await (await postWith({})).text()).toBe('Slow');
  });

  it('opens a link from another site, and nothing hidden in its pages', async () => {
    const statusOf = async (dest: string, site = 'cross-site'): Promise<number> => {
      const headers = { 'Sec-Fetch-Site': site, 'Sec-Fetch-Dest': dest };
      return (await access.server.send({ path: '/me', cookie, headers })).status;
    };

    expect(await statusOf('document')).toBe(200);
    expect(await statusOf('iframe')).toBe(403);
    expect(await statusOf('image', 'same-site')).toBe(403);
    expect(await statusOf('image', 'same-origin')).toBe(200);
  });

  it('opens the API for no session, not even with everything a form has', async () => {
    const path = '/v1/pages/p/components';

    expect((await postWith({}, path)).status).toBe(401);
    expect((await postWith({ Origin: 'https://evil.example.com' }, path)).status).toBe(401);
  });
});
