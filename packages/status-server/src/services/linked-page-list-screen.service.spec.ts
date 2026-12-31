import { LinkedPageState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openstatusSummary } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import {
  deadPage,
  type HostAnswer,
  type HostRule,
} from '../test-support/fake-guarded-fetch.spec-support.js';
import { LinkedPageWorld } from '../test-support/linked-page-world.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

const { found: words, list } = linkedPageWords;

/** Markup that stands in one form of the screen alone. */
const forms = {
  lookUp: 'name="addresses"',
  add: 'name="address"',
  title: 'name="title"',
  rename: 'name="groupOf"',
};

let world: LinkedPageWorld;

beforeEach(async () => {
  world = await LinkedPageWorld.open({
    subscriberUrl: 'https://mail.example.com',
    reportFailure: (line) => void world.logLines.push(line),
  });
});

afterEach(async () => {
  vi.useRealTimers();
  const { logLines } = world;
  await world.screens.close();
  expect(logLines).toEqual([]);
});

/** @returns a page with a name of its own, which says it is well unless told otherwise. */
function namedPage(name: string, more: Readonly<Record<string, unknown>> = {}): HostRule {
  const summary = { page: { id: `id-${name}`, name }, status: { indicator: 'none' }, ...more };
  return (path): HostAnswer =>
    path === '/api/v2/summary.json' ? { text: JSON.stringify(summary) } : { status: 404 };
}

/** @returns a host that sends everybody on to another one. */
function movedTo(host: string, name: string): HostRule {
  return (path): HostAnswer => ({
    ...(namedPage(name)(path) as HostAnswer),
    address: `https://${host}${path}`,
  });
}

/** Pastes addresses, one on each line, and presses "Look them up". */
async function lookUp(addresses: readonly string[]): Promise<Response> {
  const html = await world.screens.openScreen('/status-hub');
  return world.screens.submit(html, forms.lookUp, { addresses: addresses.join('\r\n') });
}

/** Pastes addresses and adds what was found, as it was found. */
async function addPages(addresses: readonly string[]): Promise<string> {
  const html = await (await lookUp(addresses)).text();
  return world.screens.follow(await world.screens.submit(html, forms.add, {}));
}

/** @returns what a person reads of a screen. */
function readMain(html: string): string {
  return readWords(html.slice(html.indexOf('<main')));
}

/** @returns the names on the list, in its order. */
async function listNames(): Promise<string[]> {
  return (await world.listPages()).map(({ name }) => name);
}

/** @returns the ids of the lines by their names. */
async function findIds(): Promise<ReadonlyMap<string, string>> {
  return new Map((await world.listPages()).map(({ id, name }) => [name, id]));
}

describe('pasting addresses into the status hub (F50, task 1857)', () => {
  it('finds the name and the state of each address pasted', async () => {
    world.guardedFetch.rules.set('wallets.example.com', namedPage('Wallets'));
    world.guardedFetch.rules.set('cards.example.com', () => ({ text: openstatusSummary }));

    const answer = await lookUp(['wallets.example.com', 'cards.example.com']);
    const html = await answer.text();

    expect(answer.status).toBe(200);
    expect(readMain(html)).toContain('We found 2 of 2');
    expect(html).toContain('name="name-https://wallets.example.com" value="Wallets"');
    expect(html).toContain('name="name-https://cards.example.com" value="Example"');
    expect(readMain(html)).toMatch(/wallets\.example\.com Operational .*cards\.example\.com Degr/);
    expect(await world.listPages()).toEqual([]);
  });

  it('takes an address without https, with a path and with a capital letter', async () => {
    await addPages(['one.example.com', 'https://two.example.com/history?x=1', 'THREE.Example.com']);

    expect((await world.listPages()).map(({ url }) => url)).toEqual([
      'https://one.example.com',
      'https://two.example.com',
      'https://three.example.com',
    ]);
  });

  it('offers a link without a state for a page it cannot read', async () => {
    world.guardedFetch.rules.set('health.example.com', () => ({ text: '<!doctype html>' }));
    const html = await (await lookUp(['health.example.com', 'one.example.com'])).text();
    expect(readMain(html)).toContain('We found 1 of 2');
    expect(readMain(html)).toContain(words.noState);

    const unticked = await world.screens.submit(html, forms.add, {});
    expect(readMain(await world.screens.follow(unticked))).toContain('1 status page is on');
    expect(await listNames()).toEqual(['Example']);

    const again = await (await lookUp(['health.example.com'])).text();
    const nothing = await world.screens.submit(again, forms.add, {});
    expect(nothing.status).toBe(422);
    expect(readMain(await nothing.text())).toContain(words.nothingChosen);

    const ticked = { 'link-https://health.example.com': 'on' };
    await world.screens.follow(await world.screens.submit(again, forms.add, ticked));
    expect((await world.listPages()).at(-1)).toMatchObject({
      ...{ name: 'health.example.com', url: 'https://health.example.com', isRead: false },
    });
    expect(readMain(await world.screens.openScreen('/status-hub'))).toContain(list.linkOnly);
  });

  it('says the same of a name that is unknown, private or silent', async () => {
    const { GuardedFetchProblem } = await import('../enums/guarded-fetch-problem.enum.js');
    const { addressNotPublic, nameUnknown, noAnswer } = GuardedFetchProblem;
    const rows: string[] = [];
    for (const problem of [addressNotPublic, nameUnknown, noAnswer]) {
      world.guardedFetch.rules.set('inside.example.com', () => problem);
      const html = readMain(await (await lookUp(['inside.example.com'])).text());
      rows.push(html);
    }

    expect(new Set(rows).size).toBe(1);
  });

  it('refuses this page itself, the admin and a page already there, each with its reason', async () => {
    await addPages(['one.example.com']);
    // The page answers at an address that status.yml does not know: its own id gives it away.
    world.guardedFetch.rules.set(
      'other-name.example.com',
      namedPage('Us', { page: { id: 'page' } }),
    );
    world.guardedFetch.rules.set('old.example.com', movedTo('one.example.com', 'One'));
    const asked = world.guardedFetch.requests.length;

    const answer = await lookUp([
      ...['status.example.com', 'https://admin.example.com/people', 'mail.example.com'],
      ...['one.example.com', 'localhost', 'other-name.example.com', 'old.example.com'],
    ]);
    const text = readMain(await answer.text());

    const { admin, subscriberLinks, taken, thisPage, unusable } = words.refusals;
    expect(text).toContain('We found 0 of 7');
    expect(text).toContain(`status.example.com ${thisPage}`);
    expect(text).toContain(`admin.example.com ${admin}`);
    expect(text).toContain(`mail.example.com ${subscriberLinks}`);
    expect(text).toContain(` one.example.com ${taken}`);
    expect(text).toContain(`localhost ${unusable}`);
    expect(text).toContain(`other-name.example.com ${thisPage}`);
    expect(text).toContain(`old.example.com leads to one.example.com ${taken}`);
    expect(text).not.toContain(words.addWill);
    const hosts = world.guardedFetch.requests.slice(asked).map(({ address }) => address);
    expect(hosts.filter((address) => /status|admin|mail|\/one/.test(address))).toEqual([]);
  });

  it('refuses a page that two addresses lead to', async () => {
    world.guardedFetch.rules.set('old.example.com', movedTo('new.example.com', 'One'));

    const text = readMain(await (await lookUp(['old.example.com', 'new.example.com'])).text());

    expect(text).toContain('We found 1 of 2');
    expect(text).toContain(`new.example.com ${words.refusals.twice}`);
  });

  it('saves the address at the end of the redirects and says so', async () => {
    world.guardedFetch.rules.set('old.example.com', movedTo('new.example.com', 'Fraud checks'));

    const html = await (await lookUp(['old.example.com'])).text();
    expect(readMain(html)).toContain('old.example.com leads to new.example.com');
    await world.screens.follow(await world.screens.submit(html, forms.add, {}));

    expect((await world.listPages())[0]?.url).toBe('https://new.example.com');
  });

  it('believes nothing the form says about a state', async () => {
    const html = await (await lookUp(['one.example.com', 'two.example.com'])).text();
    world.guardedFetch.rules.set('one.example.com', () => ({ text: openstatusSummary }));
    await world.screens.submit(html, forms.add, { state: 'operational', 'state-0': 'operational' });
    expect((await world.findRead('Example'))?.state).toBe(LinkedPageState.degraded);

    const later = await (await lookUp(['three.example.com', 'four.example.com'])).text();
    world.guardedFetch.rules.set('three.example.com', () => ({ text: 'no state any more' }));
    const answer = await world.screens.submit(later, forms.add, {
      'name-https://four.example.com': 'Four',
    });
    const text = await answer.text();

    expect(answer.status).toBe(422);
    expect(readMain(text)).toContain(words.notAdded);
    expect(readMain(text)).toContain('We found 1 of 2');
    expect(text).toContain('value="Four"');
    expect(await world.listPages()).toHaveLength(2);
  });

  it('has the first state on the page at once', async () => {
    world.guardedFetch.rules.set('cards.example.com', () => ({ text: openstatusSummary }));

    const html = await addPages(['cards.example.com']);

    expect(await world.show('Example')).toMatchObject({ state: LinkedPageState.degraded });
    expect(readMain(html)).toMatch(/Added\. 1 status page is on the page .*Degraded performance/);
  });

  it('looks up thirty at most and one paste at a time', async () => {
    const many = Array.from({ length: 31 }, (_, place) => `page${String(place)}.example.com`);
    const tooMany = await lookUp(many);
    expect(tooMany.status).toBe(422);
    const text = await tooMany.text();
    expect(readMain(text)).toContain(list.tooManyAddresses(31));
    expect(text).toContain('page30.example.com');
    expect(world.guardedFetch.requests).toEqual([]);

    world.guardedFetch.latencyMs = 300;
    const answers = await Promise.all([lookUp(['one.example.com']), lookUp(['two.example.com'])]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 422]);
    const refused = answers.find(({ status }) => status === 422);
    expect(readMain((await refused?.text()) ?? '')).toContain(list.busy);
    world.guardedFetch.latencyMs = 0;
    expect((await lookUp(['two.example.com'])).status).toBe(200);
  });

  it('waits for a slow page no longer than for one page, however many are pasted', async () => {
    const hosts = Array.from({ length: 20 }, (_, place) => `page${String(place)}.example.com`);
    hosts.slice(0, 12).forEach((host) => world.guardedFetch.rules.set(host, deadPage));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    world.guardedFetch.latencyMs = 1_000;
    const startMs = world.nowMs;

    const answer = lookUp(hosts);
    await world.finish(answer);

    expect(readMain(await (await answer).text())).toContain('We found 8 of 20');
    expect(world.guardedFetch.mostAtOnce).toBe(20);
    expect(world.nowMs - startMs).toBeLessThanOrEqual(9_000);
  });

  it('shows a viewer the list and no form', async () => {
    await addPages(['one.example.com', 'two.example.com']);

    for (const query of ['', '?view=order', '?rename=x']) {
      const html = await world.screens.openScreen(`/status-hub${query}`, MemberRole.viewer);
      const main = html.slice(html.indexOf('<main'));
      expect(readWords(main)).toContain('one.example.com');
      expect(main).not.toContain('<form');
      expect(main).not.toContain('view=order');
    }
    const refused = await world.screens.send(
      '/status-hub',
      new URLSearchParams({ action: 'lookUp', addresses: 'three.example.com' }),
      MemberRole.viewer,
    );
    expect(refused.status).toBe(403);
  });

  it('counts a form that is sent twice once', async () => {
    const html = await (await lookUp(['one.example.com'])).text();
    const first = await world.screens.submit(html, forms.add, {});
    const second = await world.screens.submit(html, forms.add, {});

    expect([first.status, second.status]).toEqual([303, 303]);
    expect(await world.listPages()).toHaveLength(1);
  });

  it('says of a page that somebody else added meanwhile that it is there', async () => {
    const html = await (await lookUp(['one.example.com', 'two.example.com'])).text();
    await addPages(['one.example.com']);

    const answer = await world.screens.submit(html, forms.add, {});

    expect(answer.status).toBe(409);
    expect(readMain(await answer.text())).toContain(`one.example.com ${words.refusals.taken}`);
    expect(await world.listPages()).toHaveLength(1);
  });

  it('keeps each name, group and link with its own address when a line before them is refused', async () => {
    world.guardedFetch.rules.set('a.example.com', namedPage('Alpha'));
    world.guardedFetch.rules.set('b.example.com', namedPage('Beta'));
    world.guardedFetch.rules.set('c.example.com', () => ({ text: '<!doctype html>' }));
    const pasted = ['localhost', 'a.example.com', 'b.example.com', 'c.example.com'];
    const html = await (await lookUp(pasted)).text();
    expect(html).toContain('<b data-mirror="name-https://a.example.com">Alpha</b>');
    expect(html).toContain('<b data-mirror="name-https://b.example.com">Beta</b>');

    const sent = { 'group-https://b.example.com': 'Second', 'link-https://c.example.com': 'on' };
    const answer = await world.screens.submit(html, forms.add, sent);

    expect(answer.status).toBe(303);
    const lines = (await world.listPages()).map(({ groupName, name, url }) => [
      ...[name, url, groupName],
    ]);
    expect(lines).toEqual([
      ['Alpha', 'https://a.example.com', null],
      ['Beta', 'https://b.example.com', 'Second'],
      ['c.example.com', 'https://c.example.com', null],
    ]);
  });

  it('keeps each name with its own address on the second press, after somebody else came first', async () => {
    world.guardedFetch.rules.set('a.example.com', namedPage('Alpha'));
    world.guardedFetch.rules.set('b.example.com', namedPage('Beta'));
    world.guardedFetch.rules.set('c.example.com', namedPage('Gamma'));
    const html = await (await lookUp(['a.example.com', 'b.example.com', 'c.example.com'])).text();
    await addPages(['a.example.com']);
    const held = await world.screens.submit(html, forms.add, {
      'name-https://c.example.com': 'Third',
    });
    expect(held.status).toBe(409);

    await world.screens.submit(await held.text(), forms.add, {});

    expect((await world.listPages()).map(({ name, url }) => [name, url])).toEqual([
      ['Alpha', 'https://a.example.com'],
      ['Beta', 'https://b.example.com'],
      ['Third', 'https://c.example.com'],
    ]);
  });

  it('writes a name of another page as text, and offers the group given last', async () => {
    world.guardedFetch.rules.set('one.example.com', namedPage('<script>alert(1)</script>\u202e'));
    const html = await (await lookUp(['one.example.com'])).text();
    expect(html).not.toContain('<script>alert');
    await world.screens.submit(html, forms.add, {
      'name-https://one.example.com': 'One',
      'group-https://one.example.com': 'Take payments',
    });

    const next = await (await lookUp(['two.example.com'])).text();

    expect(next).toContain('name="group-https://two.example.com" value="Take payments"');
    expect(next).toContain('<datalist id="groups"><option value="Take payments"></datalist>');
  });

  it('shows again what was typed when a name does not fit', async () => {
    const html = await (await lookUp(['one.example.com'])).text();

    const answer = await world.screens.submit(html, forms.add, {
      'name-https://one.example.com': '',
      'group-https://one.example.com': 'G',
    });
    const again = await answer.text();

    expect(answer.status).toBe(422);
    expect(readMain(again)).toContain('Give it a name.');
    expect(again).toContain('name="group-https://one.example.com" value="G"');
    expect(await world.listPages()).toEqual([]);
  });
});

describe('the list of the status hub (F50, task 1857)', () => {
  /** Puts four lines on the list: two in a group, one in another, one in none. */
  async function fillList(): Promise<void> {
    await world.screens.content.linkedPages.add(world.screens.asMember('owner'), [
      { name: 'Checkout', url: 'checkout.example.com', groupName: 'Take payments' },
      { name: 'Terminal', url: 'terminal.example.com', groupName: 'Take payments' },
      { name: 'Payouts', url: 'payouts.example.com', groupName: 'Move money' },
      { name: 'Cloud', url: 'cloud.example.com', isRead: false },
    ]);
  }

  it('says since when a page has trouble or is silent, and why', async () => {
    await fillList();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    world.guardedFetch.rules.set('payouts.example.com', () => ({ text: openstatusSummary }));
    expect(readMain(await world.screens.openScreen('/status-hub'))).toContain(list.notReadYet);
    await world.tick();
    world.guardedFetch.rules.set('terminal.example.com', deadPage);
    await world.tickMinutes(6);

    const text = readMain(await world.screens.openScreen('/status-hub'));

    expect(text).toMatch(/checkout\.example\.com Operational/);
    expect(text).toMatch(
      /terminal\.example\.com\. No state since \d\d:\d\d\. It did not answer in time\. No information/,
    );
    expect(text).toMatch(/payouts\.example\.com\. Since \d\d:\d\d\. Degraded performance/);
    expect(text).toMatch(/Without a group .*Cloud cloud\.example\.com Link only/);
  });

  it('saves the title of the list, and takes it away again', async () => {
    const { screens } = world;
    const html = await screens.openScreen('/status-hub');
    const saved = await screens.follow(
      await screens.submit(html, forms.title, { title: 'Products' }),
    );
    expect(saved).toContain('name="title" value="Products"');
    expect(readWords(await screens.openScreen('/log'))).toContain('the title of the list');

    const long = await screens.submit(saved, forms.title, { title: 'x'.repeat(256) });
    expect(long.status).toBe(422);
    await screens.submit(saved, forms.title, { title: '' });
    const { linkedPagesTitle } = await screens.content.pageSettings.read('page');
    expect(linkedPagesTitle).toBeNull();
  });

  it('gives a group another name', async () => {
    await fillList();
    const { screens } = world;
    const id = (await findIds()).get('Checkout') ?? '';
    const html = await screens.openScreen(`/status-hub?rename=${id}`);

    await screens.follow(await screens.submit(html, forms.rename, { groupName: 'Get paid' }));

    const groups = (await world.listPages()).map(({ groupName }) => groupName);
    expect(groups).toEqual(['Get paid', 'Get paid', 'Move money', null]);
  });

  it('moves a group with all its lines, and a line within its group', async () => {
    await fillList();
    const { screens } = world;
    const ids = await findIds();
    const page = 'name="groupOf" value=""';
    const html = await screens.openScreen('/status-hub?view=order');
    const down = `down:${ids.get('Checkout') ?? ''}`;

    const moved = await screens.follow(await screens.submit(html, page, { move: down }));
    expect(await listNames()).toEqual(['Payouts', 'Checkout', 'Terminal', 'Cloud']);

    const group = `name="groupOf" value="${ids.get('Checkout') ?? ''}"`;
    await screens.submit(moved, group, { move: down });
    expect(await listNames()).toEqual(['Payouts', 'Terminal', 'Checkout', 'Cloud']);
  });

  it('shows the order as it is now when a line was removed meanwhile', async () => {
    await fillList();
    const { screens } = world;
    const ids = await findIds();
    const html = await screens.openScreen('/status-hub?view=order');
    await screens.content.linkedPages.remove(screens.asMember('owner'), ids.get('Cloud') ?? '');

    const answer = await screens.submit(html, 'name="groupOf" value=""', {
      move: `down:${ids.get('Checkout') ?? ''}`,
    });

    expect(answer.status).toBe(409);
    expect(await listNames()).toEqual(['Checkout', 'Terminal', 'Payouts']);
  });
});
