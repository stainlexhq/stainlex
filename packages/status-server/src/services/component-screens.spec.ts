import { ComponentStatus } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ComponentScreens } from '../test-support/component-screens.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';

const hourMs = 60 * 60_000;
const soon = 'It is on the page in about a minute.';

/** A row of the change log, as these specs compare it. */
interface IStoredChange {
  actorId: string;
  action: string;
  targetId: string;
  detailJson: string;
}

let screens: ComponentScreens;

beforeEach(async () => {
  screens = await ComponentScreens.open();
});

afterEach(async () => {
  await screens.close();
});

/** @returns the newest rows of the change log. */
function readLog(count: number): Promise<IStoredChange[]> {
  return screens.access.server.store.reader.readAll<IStoredChange>({
    sql: 'SELECT actorId, action, targetId, detailJson FROM change ORDER BY rowid DESC LIMIT ?1',
    values: [count],
  });
}

/** @returns how many incidents there are. */
async function countIncidents(): Promise<number> {
  const rows = await screens.access.server.store.reader.readAll({
    sql: 'SELECT id FROM incident',
    values: [],
  });
  return rows.length;
}

/** @returns the status that is chosen for a component in its row or on its screen. */
function readChosen(html: string, id: string): string | null {
  return readSentForm(html, `id="status-${id}"`).form.get(`status-${id}`);
}

describe('the list of components (F50, task 1750)', () => {
  it('sets a status without an incident and logs it', async () => {
    const { id } = await screens.find('Refunds');
    const list = await screens.openScreen('/components');

    const answer = await screens.submit(list, `value="${id}"`, {
      [`status-${id}`]: 'partial_outage',
      setStatus: id,
    });

    const after = await screens.follow(answer);
    expect(readWords(after)).toContain(`Refunds: Partial outage. ${soon} No incident was opened.`);
    expect(readWords(after)).toContain('Partial outage set by hand');
    expect(readChosen(after, id)).toBe('partial_outage');
    expect((await screens.find('Refunds')).shownStatus).toBe('partial_outage');
    expect(await countIncidents()).toBe(0);
    const [change] = await readLog(1);
    expect(change).toMatchObject({ actorId: 'editor', action: 'change', targetId: id });
    expect(change?.detailJson).toContain('partial_outage');
  });

  it('counts a form that was sent twice once', async () => {
    const { id } = await screens.find('Refunds');
    const list = await screens.openScreen('/components');
    const pressed = { [`status-${id}`]: 'major_outage', setStatus: id };
    const log = await readLog(100);

    const answers = [
      await screens.submit(list, `value="${id}"`, pressed),
      await screens.submit(list, `value="${id}"`, pressed),
    ];

    expect(answers.map(({ status }) => status)).toEqual([303, 303]);
    expect(await readLog(100)).toHaveLength(log.length + 1);
  });

  it('says what the page goes on showing while an incident says something worse', async () => {
    const { id } = await screens.find('Refunds');
    await screens.openIncident('Refunds are late', 'Refunds', ComponentStatus.majorOutage);
    const list = await screens.openScreen('/components');
    expect(readWords(list)).toContain('Major outage from Refunds are late');

    const answer = await screens.submit(list, `value="${id}"`, {
      [`status-${id}`]: 'degraded_performance',
      setStatus: id,
    });

    expect(readWords(await screens.follow(answer))).toContain(
      'Refunds: Degraded performance. The page goes on showing major outage, because something open says so.',
    );
  });

  it('adds a component to a group, and a group whose components are chosen next', async () => {
    const list = await screens.openScreen('/components');
    const groupId = await screens.findGroupId('Payments');

    const added = await screens.submit(list, 'value="addComponent"', {
      name: ' Payouts ',
      groupId,
    });
    expect(readWords(await screens.follow(added))).toContain(`Payouts is added. ${soon}`);
    expect(await screens.find('Payouts')).toMatchObject({ groupId, shownStatus: 'operational' });

    const group = await screens.submit(list, 'value="addGroup"', { groupName: 'Developers' });
    const groupScreen = await screens.follow(group);
    expect(readWords(groupScreen)).toContain('Developers is added. Tick its components below.');
    expect(group.headers.get('Location')).toContain('/components/groups/');
  });

  it('folds the short forms away, and keeps one open that is in use', async () => {
    const isOpen = (html: string): boolean =>
      html.includes('<details class="panel form-fold" open>');

    expect(isOpen(await screens.openScreen('/components'))).toBe(false);
    expect(isOpen(await screens.openScreen('/components?done=added'))).toBe(true);
  });

  it('keeps what was typed and says what does not fit', async () => {
    const list = await screens.openScreen('/components');

    const empty = await screens.submit(list, 'value="addComponent"', { name: '  ' });
    expect(empty.status).toBe(422);
    expect(readWords(await empty.text())).toContain('Give it a name.');

    const long = await screens.submit(list, 'value="addGroup"', { groupName: 'x'.repeat(256) });
    expect(long.status).toBe(422);
    expect(await long.text()).toContain(`value="${'x'.repeat(256)}"`);
  });

  it('writes names as text, never as markup', async () => {
    const list = await screens.openScreen('/components');
    const answer = await screens.submit(list, 'value="addComponent"', { name: '<b>"API"</b>' });

    const after = await screens.follow(answer);

    expect(after).toContain('&lt;b&gt;&quot;API&quot;&lt;/b&gt;');
    expect(after).not.toContain('<b>"API"');
  });
});

describe('the order of the components (F50, task 1750)', () => {
  it('moves a component with the buttons and no script', async () => {
    const { id } = await screens.find('Refunds');
    const order = await screens.openScreen('/components?view=order');

    const answer = await screens.submit(order, `value="up:${id}"`, { move: `up:${id}` });

    expect((await screens.listNames()).slice(0, 3)).toEqual([
      'Payments API',
      'Refunds',
      'Checkout page',
    ]);
    // The keyboard goes on from the button that was pressed.
    const after = await screens.follow(answer);
    expect(after).toMatch(new RegExp(`<button[^>]*value="up:${id}"[^>]* autofocus>`));
    const next = await screens.submit(after, `value="up:${id}"`, { move: `up:${id}` });
    expect((await screens.listNames())[0]).toBe('Refunds');
    // At the top that button can do nothing any more, so the other one has it.
    expect(await screens.follow(next)).toMatch(
      new RegExp(`<button[^>]*value="down:${id}"[^>]* autofocus>`),
    );
  });

  it('moves a group among the components without one', async () => {
    const groupId = await screens.findGroupId('For your team');
    const order = await screens.openScreen('/components?view=order');

    await screens.submit(order, `value="down:${groupId}"`, { move: `down:${groupId}` });

    expect((await screens.listNames()).slice(3)).toEqual([
      'Webhooks',
      'Dashboard',
      'Reports',
      'Sandbox',
    ]);
  });

  it('takes the order a mouse has dragged the rows into', async () => {
    const [api, checkout, refunds] = [
      await screens.find('Payments API'),
      await screens.find('Checkout page'),
      await screens.find('Refunds'),
    ];
    const order = await screens.openScreen('/components?view=order');

    await screens.submit(order, `value="up:${refunds.id}"`, {
      order: `${refunds.id} ${checkout.id} ${api.id}`,
      move: `place:${refunds.id}`,
    });

    expect((await screens.listNames()).slice(0, 3)).toEqual([
      'Refunds',
      'Checkout page',
      'Payments API',
    ]);
  });

  it('shows the order as it is now when somebody else changed it first', async () => {
    const [refunds, checkout] = [
      await screens.find('Refunds'),
      await screens.find('Checkout page'),
    ];
    const early = await screens.openScreen('/components?view=order');
    const groupId = await screens.findGroupId('Payments');
    await screens.content.componentOrder.order(screens.asMember('owner'), groupId, [checkout.id]);

    const answer = await screens.submit(early, `value="up:${refunds.id}"`, {
      move: `up:${refunds.id}`,
    });

    expect(answer.status).toBe(409);
    const screen = await answer.text();
    expect(readWords(screen)).toContain(
      'The owner changed the order while you were looking at it. Refunds was not moved. This is the order now.',
    );
    expect(await screens.listNames()).toMatchObject([
      'Checkout page',
      'Payments API',
      'Refunds',
      ...(await screens.listNames()).slice(3),
    ]);
    const again = await screens.submit(screen, `value="up:${refunds.id}"`, {
      move: `up:${refunds.id}`,
    });
    expect(again.status).toBe(303);
  });
});

describe("a component's own screen (F50, task 1750)", () => {
  it('saves the details, and reads the day the way people write it', async () => {
    const { id } = await screens.find('Refunds');
    const screen = await screens.openScreen(`/components/${id}`);

    const answer = await screens.submit(screen, 'value="save"', {
      name: 'Refunds and credits',
      description: 'Sending money back',
      groupId: '',
      startDate: '3 March 2025',
      isUptimeShown: null,
    });

    const after = await screens.follow(answer);
    expect(readWords(after)).toContain(`Saved. ${soon}`);
    expect(await screens.find('Refunds and credits')).toMatchObject({
      description: 'Sending money back',
      groupId: null,
      startDate: '2025-03-03',
      isUptimeShown: false,
    });
    expect(readSentForm(after, 'value="save"').form.get('startDate')).toBe('3 Mar 2025');
  });

  it('says beside the field what is wrong with the first day', async () => {
    const { id } = await screens.find('Refunds');
    const screen = await screens.openScreen(`/components/${id}`);
    await screens.openIncident('Refunds are late', 'Refunds', ComponentStatus.majorOutage);
    screens.access.clock.advance(48 * hourMs);
    const errors = {
      'last week': '"last week" is not a date we can read. Write it like 10 Jan 2027.',
      '10/01/2025': 'This date can be read in two ways. Write it like 10 Jan 2027.',
      '3 March 0999': 'Write a year from 2000 to 2100.',
      '3 March': '3 Mar 2026 is still to come. Write a day that has passed, with its year.',
      '2 Jan 2026': 'There is downtime on record before this day.',
    };

    for (const [startDate, error] of Object.entries(errors)) {
      const answer = await screens.submit(screen, 'value="save"', { startDate });
      expect(answer.status).toBe(422);
      const again = await answer.text();
      expect(readWords(again)).toContain(error);
      expect(readSentForm(again, 'value="save"').form.get('startDate')).toBe(startDate);
    }
    expect((await screens.find('Refunds')).startDate).toBeNull();
  });

  it('shows both versions, and does not take back what only the other one changed', async () => {
    const { id } = await screens.find('Refunds');
    const screen = await screens.openScreen(`/components/${id}`);
    await screens.content.components.change(screens.asMember('owner'), id, {
      name: 'Refunds (beta)',
      description: 'Sending money back',
    });

    const answer = await screens.submit(screen, 'value="save"', { name: 'Credits' });

    expect(answer.status).toBe(409);
    const both = await answer.text();
    expect(readWords(both)).toContain(
      'The owner changed Refunds (beta) while you were looking at it. Your change is not saved. Both versions are below.',
    );
    expect(readWords(both)).toContain('Name Refunds (beta) Description Sending money back');
    const { form } = readSentForm(both, 'value="save"');
    expect(form.get('name')).toBe('Credits');
    expect(form.get('description')).toBe('Sending money back');

    await screens.follow(await screens.submit(both, 'value="save"', {}));
    expect(await screens.find('Credits')).toMatchObject({ description: 'Sending money back' });
  });

  it('asks again about a status that somebody else has set in the meantime', async () => {
    const { id } = await screens.find('Refunds');
    const list = await screens.openScreen('/components');
    await screens.content.components.change(screens.asMember('editor'), id, {
      ownStatus: ComponentStatus.majorOutage,
    });
    const pressed = { [`status-${id}`]: 'partial_outage', setStatus: id };

    const answer = await screens.submit(list, `value="${id}"`, pressed);

    expect(answer.status).toBe(409);
    const both = await answer.text();
    expect(readWords(both)).toContain('You changed Refunds in another window.');
    expect(readWords(both)).toContain('Status Major outage');
    expect(readChosen(both, id)).toBe('partial_outage');
    await screens.follow(await screens.submit(both, 'Set it anyway', {}));
    expect((await screens.find('Refunds')).ownStatus).toBe('partial_outage');
  });

  it('asks before it archives a component that an open incident names', async () => {
    const { id } = await screens.find('Refunds');
    const screen = await screens.openScreen(`/components/${id}`);
    const incidentId = await screens.openIncident(
      'Refunds are late',
      'Refunds',
      ComponentStatus.partialOutage,
    );

    const answer = await screens.submit(screen, 'value="archive"', {});

    expect(answer.status).toBe(409);
    const question = await answer.text();
    expect(readWords(question)).toContain(
      'Refunds is not archived yet. An open incident names it.',
    );
    expect(question).toContain('<details class="confirm" open>');
    expect(question).toContain(`<a href="/incidents/${incidentId}">Refunds are late</a>`);
    expect((await screens.find('Refunds')).archivedAt).toBeNull();

    const archived = await screens.submit(question, 'value="archive"', {});
    expect(readWords(await screens.follow(archived))).toContain('Refunds is archived.');
    expect(await screens.listNames()).not.toContain('Refunds');
    expect((await screens.request(`/components/${id}`)).status).toBe(404);
  });

  it('archives and deletes only within an hour of the sign-in, and says so before', async () => {
    const { id } = await screens.find('Refunds');
    const screen = await screens.openScreen(`/components/${id}`);
    screens.access.clock.advance(2 * hourMs);

    expect((await screens.submit(screen, 'value="archive"', {})).status).toBe(401);
    expect((await screens.find('Refunds')).archivedAt).toBeNull();
    const later = await screens.openScreen(`/components/${id}`);
    expect(readWords(later)).toContain('You signed in more than an hour ago. Sign in again');
    expect(later).not.toContain('button-destructive');
  });
});

describe("a group's screen (F50, task 1750)", () => {
  it('puts components in and out, and keeps one that somebody else put in since', async () => {
    const groupId = await screens.findGroupId('Payments');
    const path = `/components/groups/${groupId}`;
    const { form } = readSentForm(await screens.openScreen(path), 'value="save"');
    const [webhooks, refunds] = [await screens.find('Webhooks'), await screens.find('Refunds')];
    await screens.content.components.create(screens.asMember('owner'), {
      name: 'Payouts',
      groupId,
    });

    form.delete('componentIds', refunds.id);
    form.append('componentIds', webhooks.id);
    form.set('description', 'Money in and out');
    const after = await screens.follow(await screens.send(path, form));

    expect(readWords(after)).toContain(`Saved. ${soon}`);
    expect((await screens.listNames()).slice(0, 4)).toEqual([
      'Payments API',
      'Checkout page',
      'Payouts',
      'Webhooks',
    ]);
    expect((await screens.find('Refunds')).groupId).toBeNull();
  });

  it('deletes a group and leaves its components on the page', async () => {
    const groupId = await screens.findGroupId('Payments');
    const screen = await screens.openScreen(`/components/groups/${groupId}`);
    expect(readWords(screen)).toContain('Its 3 components stay on the page, without a group');

    const answer = await screens.submit(screen, 'value="delete"', {});

    expect(readWords(await screens.follow(answer))).toContain('The group is deleted.');
    expect(await screens.listNames()).toContain('Payments API');
    expect(await screens.findGroupId('Payments')).toBe('');
  });
});

describe('who may do what with components (F50, task 1750)', () => {
  it('shows a reader everything and no form, and refuses what a reader sends', async () => {
    const { id } = await screens.find('Refunds');
    const groupId = await screens.findGroupId('Payments');
    const paths = ['/components', `/components/${id}`, `/components/groups/${groupId}`];

    for (const path of [...paths, '/components?view=order']) {
      const html = await screens.openScreen(path, 'reader');
      expect(readWords(html)).toContain('Refunds');
      expect(html.match(/<form/g)).toHaveLength(1);
      expect(html).toContain('action="/sign-out"');
    }
    for (const path of paths) {
      const { form } = readSentForm(await screens.openScreen(path, 'reader'), 'formToken');
      form.set('setStatus', id);
      form.set(`status-${id}`, 'major_outage');
      expect((await screens.send(path, form, 'reader')).status).toBe(403);
    }
    expect((await screens.find('Refunds')).ownStatus).toBe('operational');
  });

  it('answers 404 for what is not there and 400 for a form that is not ours', async () => {
    const list = await screens.openScreen('/components');
    const marker = 'value="addComponent"';

    expect((await screens.request('/components/abcdefghijkl')).status).toBe(404);
    expect((await screens.request('/components/groups/abcdefghijkl')).status).toBe(404);
    const refusals: ReadonlyArray<Record<string, string>> = [
      { action: 'burn' },
      { name: 'A', changeId: '../x' },
      { name: 'A', seenRevision: '1e9' },
      { move: 'sideways:abcdefghijkl' },
    ];
    for (const values of refusals) {
      expect((await screens.submit(list, marker, values)).status).toBe(400);
    }
    expect(await screens.listNames()).toHaveLength(7);
  });
});
