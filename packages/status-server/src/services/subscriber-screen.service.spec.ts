import { ChangeActorKind, StatusMailVerdict } from '@stainlex/status';
import { dumpDatabase } from '@stainlex/status/test-support/private-strings';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sessionRules } from '../constants/session-rules.constant.js';
import { subscribersPath as path } from '../constants/subscribers-path.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { ISubscriberListExport } from '../interfaces/i-subscriber-list-export.js';
import type { ScreenBrowser } from '../test-support/screen-browser.spec-support.js';
import { readMain, SubscriberScreens } from '../test-support/subscriber-screens.spec-support.js';

const { owner, editor, viewer } = MemberRole;

const ada = 'ada@example.com';
const bob = 'bob@example.com';

let screens: SubscriberScreens;
beforeEach(async () => {
  screens = await SubscriberScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** @returns the id of a subscriber. */
async function findId(address: string): Promise<string> {
  const people = await screens.world.listSubscribers();
  return people.find((person) => person.address === address)?.id ?? '';
}

/** @returns everything in the database. */
function dump(): Promise<string> {
  return dumpDatabase(screens.world.access.server.database);
}

/** @returns where a button that is a link leads. */
function findLink(html: string, label: string): string {
  const link = new RegExp(`href="([^"]*)">${label}</a>`).exec(html)?.[1] ?? '';
  return link.replaceAll('&amp;', '&');
}

/** Types into the search, and opens where it leads. */
async function find(browser: ScreenBrowser, text: string): Promise<string> {
  const answer = await browser.submit(path, { action: 'find', text });
  const location = answer.headers.get('Location');
  if (location !== null) return browser.open(location);
  browser.html = await answer.text();
  return browser.html;
}

describe('the subscribers screen (F50, task 1794)', () => {
  it('finds one person and deletes every trace but the hash', async () => {
    await screens.world.subscribe(ada, ['webhooks0001']);
    await screens.world.subscribe(bob);
    const personId = await findId(ada);
    const browser = await screens.openAs(owner);

    const shown = readMain(await find(browser, ' Ada@Example.com '));
    expect(shown).toContain(ada);
    expect(shown).toContain('Webhooks');
    expect(shown).not.toContain(bob);

    const answer = await browser.submit(path, { action: 'delete', personId });
    expect(answer.status).toBe(303);
    expect(readMain(await browser.open(answer.headers.get('Location') ?? ''))).toContain(
      'Deleted.',
    );
    expect((await screens.world.listSubscribers()).map(({ address }) => address)).toEqual([bob]);
    const hash = await screens.world.hash(ada);
    expect(await screens.world.read('SELECT addressHash, reason FROM suppression')).toEqual([
      { addressHash: hash, reason: 'deleted' },
    ]);
    expect(await dump()).not.toContain(ada);
    expect(
      await screens.world.read(
        `SELECT 1 FROM notice WHERE subjectId = '${personId}' UNION ALL SELECT 1 FROM delivery WHERE subscriberId = '${personId}'`,
      ),
    ).toEqual([]);
  });

  it('asks for a fresh sign-in before an export', async () => {
    await screens.world.subscribe(ada);
    const browser = await screens.openAs(owner);
    screens.world.access.clock.advance(sessionRules.recentSignInMs + 1);

    const refused = await browser.submit(path, { action: 'export', format: 'csv' });
    expect(refused.status).toBe(401);
    expect(await refused.text()).not.toContain(ada);
    const html = await browser.open(path);
    expect(html).not.toContain('value="export"');
    expect(readMain(html)).toContain('Sign in again');

    const fresh = await screens.openAs(owner);
    const file = await fresh.submit(path, { action: 'export', format: 'csv' });
    expect(file.status).toBe(200);
    expect(file.headers.get('Content-Disposition')).toBe('attachment; filename="subscribers.csv"');
    expect(await file.text()).toContain(ada);
  });

  it('writes each download of the list into the change log: who, when and how many, and no address', async () => {
    await screens.world.subscribe(ada);
    await screens.world.subscribe(bob);
    const browser = await screens.openAs(owner);
    await browser.submit(path, { action: 'export', format: 'csv' });
    screens.world.access.clock.advance(1_000);
    await browser.submit(path, { action: 'export', format: 'json' });

    const lines = await screens.world.read<{ actorId: string; at: number; detailJson: string }>(
      "SELECT actorId, at, detailJson FROM change WHERE action = 'export' ORDER BY at",
    );
    const now = screens.world.access.clock.now().getTime();
    expect(lines).toMatchObject([
      { actorId: 'owner', at: now - 1_000 },
      { actorId: 'owner', at: now },
    ]);
    expect(lines[0]?.detailJson).toContain('"2"');
    expect(JSON.stringify(lines)).not.toContain('@');
    const log = readMain(await browser.open('/log'));
    expect(log).toContain('The owner downloaded the list of all subscribers (2)');
  });

  it('says in the change log who imported how many', async () => {
    const { access } = screens.world;
    const { imports } = access.buildServerModule().createSubscriberTools(access.server.store);
    const lines = ['email,confirmed_at,consent_source', `${ada},2025-05-01,Our form`, bob];
    const bytes = new TextEncoder().encode(lines.join('\n'));
    await imports.import(
      { kind: ChangeActorKind.host, id: null },
      { bytes, ownerWords: null, isDryRun: false },
    );

    const log = readMain(await (await screens.openAs(owner)).open('/log'));
    expect(log).toContain('imported subscribers (2, 1 to be asked first)');
    expect(log).not.toContain('@');
  });

  it('shows an old session counts only, with one way to sign in again', async () => {
    await screens.world.subscribe(ada);
    const personId = await findId(ada);
    const browser = await screens.openAs(owner);
    screens.world.access.clock.advance(sessionRules.recentSignInMs + 1);

    for (const query of ['', '?channel=email&state=active', `?person=${personId}`]) {
      const html = await browser.open(`${path}${query}`);
      const main = html.slice(html.indexOf('<main'));
      expect(readMain(html)).toMatch(/Active 1 /);
      expect(main).not.toContain(ada);
      expect(main).not.toContain('state=active"');
      const links = [...main.matchAll(/href="(\/sign-in[^"]*)"/g)].map(([, link]) => link);
      const back = new URLSearchParams({ returnTo: `${path}${query}` });
      expect(links).toEqual([`/sign-in?${back.toString()}`]);
    }
  });

  it('keeps the address of a person out of the history of the browser', async () => {
    await screens.world.subscribe(ada);
    const browser = await screens.openAs(owner, `?person=${await findId(ada)}`);
    expect(/<title>(.*)<\/title>/.exec(browser.html)?.[1]).toBe('Subscriber | Acme admin');
    expect(browser.html).toContain(`<h1>${ada}</h1>`);
  });

  it('writes a cell that starts with = as text in the CSV', async () => {
    const starts = ['=', '+', '-'];
    for (const start of starts) await screens.world.subscribe(`${start}1@example.com`);
    await screens.world.subscribe(ada, ['webhooks0001', 'paymentsapi1']);
    await screens.world.subscribe(bob, ['webhooks0001']);
    await screens.world.access.server.database.writeBatch([
      {
        sql: `UPDATE component SET name = '@now, "or" never' WHERE id = 'webhooks0001'`,
        values: [],
      },
    ]);
    const browser = await screens.openAs(owner);

    const file = await browser.submit(path, { action: 'export', format: 'csv' });
    const lines = (await file.text()).split('\n');

    expect(lines[0]).toBe(
      'email,components,confirmed_at,consent_source,consent_text,state,channel,other_address,signed_up_at,whole_page',
    );
    expect(starts.map((start) => lines.some((line) => line.startsWith(`'${start}1@`)))).toEqual([
      ...[true, true, true],
    ]);
    const adaLine = lines.find((line) => line.startsWith(ada)) ?? '';
    expect(adaLine).toContain(
      `${ada},"Payments API; @now, ""or"" never",2026-01-01T00:00:00.000Z,`,
    );
    expect(adaLine).toContain(',active,email,,');
    expect(lines.find((line) => line.startsWith(bob))).toContain(`${bob},"'@now, `);
  });

  it('gives all that is kept as JSON, but no token and no hash', async () => {
    const token = await screens.world.subscribe(ada, ['webhooks0001']);
    const browser = await screens.openAs(owner);
    const file = await browser.submit(path, { action: 'export', format: 'json' });
    const text = await file.text();

    expect((JSON.parse(text) as ISubscriberListExport).subscribers).toMatchObject([
      { address: ada, channel: 'email', state: 'active', components: ['Webhooks'] },
    ]);
    expect(text).not.toContain(token);
    expect(text).not.toContain(await screens.world.hash(ada));

    const personId = await findId(ada);
    const own = await browser.submit(path, { action: 'exportPerson', personId });
    expect(own.headers.get('Content-Disposition')).toBe('attachment; filename="subscriber.json"');
    expect(await own.json()).toMatchObject({ address: ada, emails: [{ kind: 'confirm' }] });
  });

  it('logs the id and never the address', async () => {
    await screens.world.subscribe(ada);
    await screens.world.subscribe(bob);
    await screens.quarantine(bob);
    const [adaId, bobId] = [await findId(ada), await findId(bob)];
    const browser = await screens.openAs(owner);
    await browser.open(`${path}?person=${adaId}`);
    await browser.submit(path, { action: 'delete', personId: adaId });
    await browser.open(`${path}?person=${bobId}`);
    const { headers } = await browser.submit(path, { action: 'putBack', personId: bobId });
    // An address in an address would be in the log of every proxy.
    expect(headers.get('Location')).toBe(`${path}?person=${bobId}&done=putBack`);

    const changes = await screens.world.read<{ line: string; detailJson: string }>(
      "SELECT actorId || ' ' || action || ' ' || targetKind || ' ' || targetId AS line, detailJson FROM change ORDER BY rowid",
    );
    expect(changes.map(({ line }) => line)).toEqual([
      `owner delete subscriber ${adaId}`,
      `owner putBack subscriber ${bobId}`,
    ]);
    expect(changes.map(({ detailJson }) => detailJson).join()).not.toContain('@');
    expect(screens.world.logLines.join()).not.toContain('@');
    const log = readMain(await browser.open('/log'));
    expect(log).toContain(`The owner deleted the subscriber ${adaId}`);
    expect(log).toContain(`The owner put the subscriber ${bobId} back`);
    expect(log).not.toContain('@');
  });

  it('puts one quarantined address back', async () => {
    await screens.world.subscribe(ada);
    await screens.world.subscribe(bob);
    await screens.quarantine(ada);
    await screens.quarantine(bob);
    const browser = await screens.openAs(owner, '?channel=email&state=quarantined');
    expect(readMain(browser.html)).toContain(ada);
    const personId = await findId(ada);
    await browser.open(`${path}?person=${personId}`);
    expect(browser.html).toContain('value="putBack"');

    const answer = await browser.submit(path, { action: 'putBack', personId });
    expect(answer.status).toBe(303);
    const people = await screens.world.listSubscribers();
    expect(people.map(({ quarantinedAt, state }) => [state, quarantinedAt])).toEqual([
      ['active', null],
      ['quarantined', 5],
    ]);
    const html = await browser.open(answer.headers.get('Location') ?? '');
    expect(readMain(html)).toContain('Put back.');
    expect(html).not.toContain('value="putBack"');
  });

  it('never makes somebody active who is not put aside', async () => {
    await screens.world.signUp(ada);
    const browser = await screens.openAs(owner);
    await browser.submit(path, { action: 'putBack', personId: await findId(ada) });
    expect(await screens.world.readSubscriber()).toMatchObject({ state: 'unconfirmed' });
    expect(await screens.world.read('SELECT 1 FROM change')).toEqual([]);
  });

  it('shows an editor and a viewer counts only', async () => {
    await screens.world.subscribe(ada);
    await screens.world.signUp(bob);
    const personId = await findId(ada);
    for (const role of [editor, viewer]) {
      const browser = await screens.openAs(role);
      const shown = readMain(browser.html);
      expect(shown).toContain('1 person gets status updates about Acme.');
      expect(shown).toMatch(/Active 1 .*Not confirmed yet 1/);
      for (const query of [`?person=${personId}`, '?channel=email&state=active']) {
        const html = browser.html + (await browser.open(`${path}${query}`));
        expect(html).not.toContain('@example.com</');
        expect(html).not.toContain(ada);
        expect(html).not.toContain(personId);
      }
      expect((await browser.submit(path, { action: 'export', format: 'csv' })).status).toBe(403);
    }
  });

  it('shows the newest first, a page at a time, and searches by a part of the address', async () => {
    await screens.world
      .write(`WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < 60)
      INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
      SELECT 'p' || value, 'page', 'email', 'p' || value || '@example.com', 'hash' || value, 'active', 1, 't' || value, value, '{}'
      FROM number`);
    const browser = await screens.openAs(owner);
    const first = readMain(browser.html);
    expect(first).toContain('1 to 25 of 60');
    expect(first).toContain('p60@example.com');
    expect(first).not.toContain('p35@example.com');
    // Somebody of the first part, and the last one shown, leave while it is read.
    await screens.world.write("DELETE FROM subscriber WHERE id IN ('p50', 'p36')");
    const second = readMain(await browser.open(findLink(browser.html, 'Older')));
    expect(second).toContain('24 to 48 of 58');
    expect(second).toContain('p35@example.com');
    expect(second).toContain('p11@example.com');
    expect(readMain(await browser.open(findLink(browser.html, 'Older')))).toContain(
      '49 to 58 of 58',
    );
    expect(browser.html).not.toContain('>Older<');
    expect(readMain(await browser.open(findLink(browser.html, 'Newer')))).toBe(second);
    expect(readMain(await browser.open(findLink(browser.html, 'Newer')))).toContain(
      '1 to 23 of 58',
    );
    expect(browser.html).not.toContain('>Newer<');

    const found = readMain(await find(browser, 'P1'));
    expect(found).toContain('p19@example.com');
    expect(found).not.toContain('p21@example.com');
    expect(readMain(await find(browser, '%'))).toContain('Nobody here has that in the address.');
  });

  it('says that the mail is paused, since when, why, and how it goes on', async () => {
    await screens.world.subscribe(ada);
    const nowMs = screens.world.access.clock.now().getTime();
    const minuteMs = 60_000;
    const pause = (untilMs: number): Promise<void> =>
      screens.world.write(`INSERT OR REPLACE INTO mailPause (channel, since, untilAt, reason)
        VALUES ('email', ${String(nowMs - minuteMs)}, ${String(untilMs)}, '535 5.7.8 wrong password.')`);
    await pause(nowMs + 2 * minuteMs);

    const browser = await screens.openAs(viewer);
    const shown = readMain(browser.html);
    expect(shown).toContain('No status updates go out by email at the moment.');
    expect(shown).toContain('Since 31 Dec 2025, 23:59');
    expect(shown).toContain('It says: 535 5.7.8 wrong password.');
    expect(shown).toContain('We try again at 00:02');
    expect(shown).toContain('Status updates wait for your email provider.');
    await pause(nowMs - 1);
    expect(readMain(await browser.open(path))).toContain('We are trying again now');
  });

  it.each([1, 2, 3])(
    'never says that mail goes out while the provider refuses that of %i subscribers',
    async (peopleCount) => {
      const { world } = screens;
      for (const name of ['ada', 'bob', 'cyd'].slice(0, peopleCount)) {
        await world.signUp(`${name}@example.com`);
      }
      world.mailer.outcome = { verdict: StatusMailVerdict.pause, reason: '535 5.7.8 no login' };
      const browser = await screens.openAs(viewer);
      const sender = world.createMailPart();
      // Every message has failed before from the second try on.
      for (const waitMinutes of [0, 1, 2, 5, 10]) {
        world.access.clock.advance(waitMinutes * 60_000);
        await sender.run();
        const shown = readMain(await browser.open(path));
        expect(shown).toContain('No status updates go out by email at the moment.');
        expect(shown).toContain('It says: 535 5.7.8 no login.');
        expect(shown).toContain('Status updates wait for your email provider.');
        expect(shown).not.toContain('Status updates go out by email.');
      }

      world.mailer.outcome = { verdict: StatusMailVerdict.accepted, reason: null };
      world.access.clock.advance(10 * 60_000);
      await sender.run();
      const shown = readMain(await browser.open(path));
      expect(shown).toContain('Status updates go out by email.');
      expect(shown).not.toContain('at the moment');
    },
  );

  it('counts what waits, and leads an owner to the test email', async () => {
    await screens.world.signUp(ada);
    const browser = await screens.openAs(owner);
    expect(readMain(browser.html)).toMatch(/Waiting 1 /);
    expect(browser.html).toContain('href="/subscribers/test"');
    expect(readMain(browser.html)).toContain('Status updates go out by email.');
    await screens.world.switchOff();
    expect(readMain(await browser.open(path))).toContain(
      'No status updates go out by email until a test email has passed.',
    );
    expect(await browser.open('/subscribers/test')).toContain(`<a class="back" href="${path}">`);
  });

  it('says that somebody has gone meanwhile', async () => {
    const token = await screens.world.subscribe(ada);
    const personId = await findId(ada);
    const browser = await screens.openAs(owner, `?person=${personId}`);
    await screens.world.leave(token);
    const answer = await browser.submit(path, { action: 'delete', personId });
    expect(readMain(await browser.open(answer.headers.get('Location') ?? ''))).toContain(
      'This person is not here any more.',
    );
    expect(await screens.world.read('SELECT reason FROM suppression')).toEqual([
      { reason: 'left' },
    ]);
  });
});
