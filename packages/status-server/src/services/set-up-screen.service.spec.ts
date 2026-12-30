import { createStatusModule } from '@stainlex/status';
import { holdToD1Limits } from '@stainlex/status/test-support/d1-limits';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { interruptBeforeBatch } from '@stainlex/status/test-support/status-store-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { AdminAccess, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';

/** A row of the page or of a component. */
interface INamedRow {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
}

const filledIn = {
  name: 'Larkmoor status',
  components: 'Website\nPayments API',
  timeZone: 'Asia/Kolkata',
};

let access: AdminAccess;
let send: ITestServer['send'];
let owner: string;

beforeEach(async () => {
  access = await AdminAccess.open();
  send = await access.openAdmin();
  owner = await access.signIn(MemberRole.owner);
});

afterEach(async () => {
  await access.close();
});

/** @returns the rows of a table, by their place on the page where they have one. */
function readRows(table: 'page' | 'component'): Promise<INamedRow[]> {
  const order = table === 'page' ? 'id' : 'position';
  return access.server.store.reader.readAll<INamedRow>({
    sql: `SELECT * FROM ${table} ORDER BY ${order}`,
    values: [],
  });
}

async function readNames(table: 'page' | 'component'): Promise<string[]> {
  return (await readRows(table)).map(({ name }) => name);
}

/** @returns the form of the set-up screen as an owner fills it in. */
async function fillIn(values: Partial<typeof filledIn> = {}): Promise<URLSearchParams> {
  const html = await (await send({ path: '/set-up', cookie: owner })).text();
  const { form } = readSentForm(html, 'name="components"');
  Object.entries({ ...filledIn, ...values }).forEach(([name, value]) => {
    form.set(name, value);
  });
  return form;
}

function post(form: URLSearchParams, sendForm = send): Promise<Response> {
  return sendForm({ method: 'POST', path: '/set-up', form, cookie: owner });
}

describe('SetUpScreenService (F50, task 1749)', () => {
  it('goes from an empty database to a live page in one post', async () => {
    const home = await send({ path: '/', cookie: owner });
    expect([home.status, home.headers.get('Location')]).toEqual([303, '/set-up']);

    const answer = await post(await fillIn());

    expect(answer.status).toBe(303);
    const donePath = answer.headers.get('Location') ?? '';
    const done = await (await send({ path: donePath, cookie: owner })).text();
    expect(readWords(done)).toContain(
      'Published. In about a minute your page is at status.example.com .',
    );
    expect(done).toContain('<a class="button" href="https://status.example.com">');
    expect(done).toContain('href="/people"');

    const target = new InMemoryPublishTarget();
    const [page] = await readRows('page');
    await createStatusModule(access.parts)
      .createPublishPass({
        store: access.server.store,
        target,
        isEmergencyFile: null,
        settings: {
          pageId: page?.id ?? '',
          publicUrl: 'https://status.example.com',
          generator: '9.9.9',
        },
      })
      .publish();
    const front = readWords((await target.read('index.html'))?.text ?? '');
    expect(front).toContain('Larkmoor status');
    expect(front).toContain('Website');
    expect(front).toContain('Payments API');
    expect(front).toContain('Operational');
  });

  it('makes one component for each line and skips empty ones', async () => {
    await post(await fillIn({ components: '\r\n  Website \r\n\r\n   \r\nAPI\nPayments <EU>\n' }));

    expect(await readNames('component')).toEqual(['Website', 'API', 'Payments <EU>']);
  });

  it('shows the screen only while there is no page', async () => {
    expect((await send({ path: '/set-up', cookie: owner })).status).toBe(200);
    const [form, lateForm] = [await fillIn(), await fillIn({ name: 'Another' })];
    await post(form);

    const again = await send({ path: '/set-up', cookie: owner });
    expect(again.status).toBe(404);
    expect(readWords(await again.text())).toContain('This status page is set up already');
    expect((await post(lateForm)).status).toBe(404);
    expect(await readNames('page')).toEqual(['Larkmoor status']);
  });

  it('makes one page when two owners post at the same moment', async () => {
    const [form, otherForm] = [await fillIn(), await fillIn({ name: 'Another' })];
    let isFirst = true;
    const database = interruptBeforeBatch(access.server.database, async () => {
      if (!isFirst) return;
      isFirst = false;
      expect((await post(otherForm)).status).toBe(303);
    });
    const slowStore = createStatusModule(access.parts).createStore(database);
    // Only the write is slow: what counts the request writes too, and has nothing to do with this.
    const { store } = access.server;
    const slowSend = await access.openAdmin({
      store: { ...store, contentWrites: slowStore.contentWrites },
    });

    const answer = await post(form, slowSend);

    expect(answer.status).toBe(404);
    expect(readWords(await answer.text())).toContain('This status page is set up already');
    expect(await readNames('page')).toEqual(['Another']);
    expect(await readNames('component')).toEqual(['Website', 'Payments API']);
  });

  it('answers a form that is sent twice as the first time, and one that was changed since with no', async () => {
    const form = await fillIn();
    const answers = await Promise.all([post(form), post(form)]);
    expect(answers.map(({ status }) => status)).toEqual([303, 303]);

    form.set('name', 'Another');
    expect((await post(form)).status).toBe(404);
    expect(await readNames('page')).toEqual(['Larkmoor status']);
    expect(await readNames('component')).toHaveLength(2);
  });

  it('keeps what was typed and says what is missing, the time zone too', async () => {
    const answer = await post(
      await fillIn({ name: ' ', components: 'Website\n&co', timeZone: '' }),
    );
    const html = await answer.text();

    expect(answer.status).toBe(422);
    expect(readWords(html)).toContain('Give the page a name.');
    expect(readWords(html)).toContain('Choose a time zone from the list.');
    expect(html).toContain('Website\n&amp;co</textarea>');
    expect(html).toContain('<details data-time-zone open>');

    const long = await post(await fillIn({ components: `API\n${'x'.repeat(256)}` }));
    expect(readWords(await long.text())).toContain('is longer than 255 characters');
    const none = await post(await fillIn({ components: ' \n' }));
    const noneHtml = await none.text();
    expect(readWords(noneHtml)).toContain('Write at least one component.');
    // The list of time zones is closed again under the one that was chosen.
    expect(noneHtml).toContain('<option value="Asia/Kolkata" selected>');
    expect(noneHtml).toContain('<details data-time-zone>');
    expect(await readRows('page')).toEqual([]);
  });

  it('tells somebody who is not an owner who sets the page up', async () => {
    for (const role of [MemberRole.viewer, MemberRole.editor]) {
      const cookie = await access.signIn(role);
      const home = await send({ path: '/', cookie });
      expect(home.status).toBe(404);
      expect(readWords(await home.text())).toContain('An owner gives it a name');
      expect((await send({ path: '/set-up', cookie })).status).toBe(403);
      const form = { ...filledIn, formToken: (await access.readMember(cookie)).formToken };
      expect((await send({ method: 'POST', path: '/set-up', form, cookie })).status).toBe(403);
    }
    const components = await send({ path: '/components', cookie: owner });
    expect(await components.text()).toContain('<a class="button" href="/">');
    expect(await readRows('page')).toEqual([]);
  });

  it('makes hundreds of components within the limits of D1', async () => {
    const names = Array.from({ length: 400 }, (_, index) => `Component ${String(index)}`);
    const database = holdToD1Limits(access.server.database);
    const store = createStatusModule(access.parts).createStore(database);
    const form = await fillIn({ components: names.join('\n') });

    expect((await post(form, await access.openAdmin({ store }))).status).toBe(303);
    expect(await readNames('component')).toEqual(names);
  });
});
