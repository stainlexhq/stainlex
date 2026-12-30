import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { AdminAccess, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { ScreenBrowser, testPage } from '../test-support/screen-browser.spec-support.js';

type Row = Record<string, string | number | null>;

const text = 'Anna "the <b>night</b>" Weber';
const typed = { action: 'add', name: text, email: 'anna@example.com', role: 'editor' };

let access: AdminAccess;
let send: ITestServer['send'];
let browser: ScreenBrowser;

beforeEach(async () => {
  access = await AdminAccess.open();
  await access.server.database.writeBatch([testPage]);
  send = await access.openAdmin();
  browser = new ScreenBrowser(send, await access.signIn('owner'));
  await browser.open('/people');
});

afterEach(async () => {
  await access.close();
});

function read(sql: string): Promise<Row[]> {
  return access.server.store.reader.readAll<Row>({ sql, values: [] });
}

/** Ends every session, as time or an owner does. */
async function endSessions(): Promise<void> {
  await access.server.database.writeBatch([{ sql: 'DELETE FROM session', values: [] }]);
}

function unescape(markup: string): string {
  return markup
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

/** Presses the button of the form that a page keeps, as the browser of a session does. */
function sendKeptForm(html: string, cookie: string): Promise<Response> {
  const [, path = '', content = ''] =
    /<form method="post" action="([^"]*)" autocomplete="off">(.*?)<\/form>/s.exec(
      html.replace(/<nav.*<\/nav>/s, ''),
    ) ?? [];
  const inputs = content.matchAll(/type="hidden" name="([^"]*)" value="([^"]*)"/g);
  const form = new URLSearchParams(
    [...inputs].map(([, name = '', value = '']): [string, string] => [name, unescape(value)]),
  );
  return send({ method: 'POST', path, cookie, form });
}

describe('RefusalPageService, a form whose session ended meanwhile (F50, task 1759)', () => {
  it('leads whoever follows a link on to the sign-in at once, and from there back to it', async () => {
    for (const [path, address] of [
      ['/', '/sign-in'],
      ['/incidents/abc?edit=draft', '/sign-in?returnTo=%2Fincidents%2Fabc%3Fedit%3Ddraft'],
    ] as const) {
      const answer = await send({ path });

      expect(answer.status).toBe(401);
      expect(await answer.text()).toContain(
        `<meta http-equiv="refresh" content="0;url=${address}">`,
      );
    }
  });

  it('keeps what somebody wrote, and sends it once they are signed in again', async () => {
    await endSessions();
    const refused = await browser.submit('/people', typed);
    const refusedPage = await refused.text();

    expect(refused.status).toBe(401);
    expect(refusedPage).toContain('Sign in to go on');
    expect(refusedPage).toContain('href="/sign-in?returnTo=%2Fsigned-in" target="_blank"');
    expect(refusedPage).not.toContain('name="formToken"');
    expect(refusedPage).not.toContain('<b>night</b>');

    // Somebody who presses the button too early still has it all.
    const tooEarly = await (await sendKeptForm(refusedPage, '')).text();
    const cookie = await access.signIn('owner');
    const asked = await sendKeptForm(tooEarly, cookie);
    const question = await asked.text();

    expect(question).toContain('You are signed in as The owner.');
    expect(await read("SELECT id FROM member WHERE email = 'anna@example.com'")).toEqual([]);

    expect((await sendKeptForm(question, cookie)).status).toBe(303);
    expect(await read("SELECT name FROM member WHERE email = 'anna@example.com'")).toEqual([
      { name: text },
    ]);
    // The form is the same one, so sending it again makes nobody new.
    expect((await sendKeptForm(question, cookie)).status).toBe(303);
  });

  it('keeps it too when the change needs a new sign-in, whoever finds that out', async () => {
    await browser.open('/components');
    await browser.submit('/components', { action: 'addGroup', groupName: 'Core' });
    const [{ id } = {}] = await read('SELECT id FROM componentGroup');
    const path = `/components/groups/${String(id)}`;
    await browser.open(path);
    access.clock.advance(sessionRules.recentSignInMs);

    for (const [formPath, form] of [
      ['/people', typed],
      [path, { action: 'delete', note: text }],
    ] as const) {
      const refused = await browser.submit(formPath, form);
      const page = await refused.text();
      expect(refused.status).toBe(401);
      expect(page).toContain('Sign in again to go on');
      expect(page).toContain('value="Anna &quot;the');
      expect(page).toContain(`action="${formPath}"`);
    }
  });

  it('keeps every value of a field that is sent several times', async () => {
    await endSessions();
    const form = new URLSearchParams([
      ['componentIds', 'a'],
      ['componentIds', 'b'],
    ]);
    const answer = await send({ method: 'POST', path: '/components', form });
    const page = await answer.text();

    expect(page).toContain('name="componentIds" value="a"');
    expect(page).toContain('name="componentIds" value="b"');
  });

  it('says that a chosen image has to be chosen again, and once more after the sign-in', async () => {
    const lost = 'The image you chose is not kept. Go on, then choose it again.';
    const openHeldForm = async (file: File): Promise<string> => {
      const form = new FormData();
      form.set('name', text);
      form.set('logoFile', file);
      return (await send({ method: 'POST', path: '/settings', form })).text();
    };
    await endSessions();

    const refused = await openHeldForm(new File(['bytes'], 'logo.png'));
    expect(refused).toContain(lost);
    const cookie = await access.signIn('owner');
    const question = await (await sendKeptForm(refused, cookie)).text();
    expect(question).toContain('Go on with your change?');
    expect(question).toContain(lost);

    // What a browser sends for a field nobody filled in.
    expect(await openHeldForm(new File([], ''))).not.toContain(lost);
  });

  it('puts what was written in no address, no cookie, no log and not in the database', async () => {
    const reports: string[] = [];
    send = await access.openAdmin({ reportFailure: (line) => void reports.push(line) });
    browser = new ScreenBrowser(send, browser.cookie);
    await endSessions();

    const answer = await browser.submit('/people', typed);
    const tables = await read("SELECT name FROM sqlite_master WHERE type = 'table'");
    const rows = await Promise.all(
      tables.map(({ name }) => read(`SELECT * FROM "${String(name)}"`)),
    );

    expect(JSON.stringify([...answer.headers, ...rows, reports])).not.toContain('Anna');
  });

  it('gives nothing back to a form of another site', async () => {
    const answer = await send({
      method: 'POST',
      path: '/people',
      cookie: browser.cookie,
      form: typed,
      headers: { Origin: 'https://evil.example' },
    });

    expect(answer.status).toBe(403);
    expect(await answer.text()).not.toContain('Anna');
  });

  it('tells the new tab to go back to the other one', async () => {
    const answer = await send({ path: '/signed-in', cookie: browser.cookie });

    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain('Go back to the tab');
    expect((await send({ path: '/signed-in' })).status).toBe(401);
  });
});

describe('RefusalPageService, the pages that say no (F50, task 1759)', () => {
  it('has the name of the page, and the menu for somebody who is signed in', async () => {
    const cookie = await access.signIn(MemberRole.viewer);
    for (const [path, status] of [
      ['/nowhere', 404],
      ['/people', 403],
    ] as const) {
      const answer = await send({ path, cookie });
      const page = await answer.text();
      expect(answer.status).toBe(status);
      expect(page).toContain('| Acme admin</title>');
      expect(page).toContain('aria-label="Admin"');
      expect(page).not.toContain('action="/sign-in"');
    }
  });

  it('has a way to sign in and to the public page for everybody else', async () => {
    for (const [path, status] of [
      ['/nowhere', 404],
      ['/people', 401],
      ['/sign-in/link/dead', 404],
    ] as const) {
      const answer = await send({ path });
      const page = await answer.text();
      expect(answer.status).toBe(status);
      expect(page).toContain('| Acme admin</title>');
      expect(page).toContain('action="/sign-in"');
      expect(page).toContain('href="https://status.example.com"');
    }
  });

  it('offers no sign-in while nobody can sign in', async () => {
    await access.server.database.writeBatch([
      { sql: 'DELETE FROM session', values: [] },
      { sql: 'DELETE FROM member', values: [] },
    ]);
    send = await access.openAdmin();
    const page = await (await send({ path: '/people' })).text();

    expect(page).toContain('Nobody can sign in yet');
    expect(page).toContain('href="https://status.example.com"');
    expect(page).not.toContain('action="/sign-in"');
  });

  it('still says something when the database does not answer', async () => {
    vi.spyOn(access.server.store.reader, 'readAll').mockRejectedValue(new Error('locked'));
    const answer = await send({ path: '/people', cookie: browser.cookie });

    expect(answer.status).toBe(500);
    expect(await answer.text()).toContain('Something went wrong here');
  });
});
