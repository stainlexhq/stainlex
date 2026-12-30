import type { IStatusFeed } from '@stainlex/monitor';
import { ComponentStatus, type IWatchingCheck } from '@stainlex/status';
import {
  FeedRecorder,
  recordingStartMs,
  type RunLetter,
} from '@stainlex/status/test-support/recorded-feeds';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkWords } from '../constants/check-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { ComponentScreens } from '../test-support/component-screens.spec-support.js';
import { readSentForm, readWords } from '../test-support/sent-page.spec-support.js';
import { FeedSourceService } from './feed-source.service.js';

const store = 's3://acme-monitor/history';
const checksForm = 'value="checks"';
const minuteMs = 60_000;

let screens: ComponentScreens;

/** Has a tick keep the feeds of some locations. */
async function keepFeeds(...feeds: readonly IStatusFeed[]): Promise<void> {
  const { clock, server } = screens.access;
  await new FeedSourceService(server.store, clock).keep([
    {
      store,
      problem: null,
      feeds: feeds.map((feed) => ({ location: feed.location, feed, problem: null })),
    },
  ]);
}

/** @returns the feed after some runs a minute apart, the last one now. */
function record(runs: Readonly<Record<string, string>>, location = 'default'): IStatusFeed {
  const recorder = new FeedRecorder({ location });
  const length = Math.max(...Object.values(runs).map((letters) => letters.length));
  const feeds = Array.from({ length }, (_run, index) =>
    recorder.run(
      recordingStartMs + (index + 1 - length) * minuteMs,
      Object.fromEntries(
        Object.entries(runs).map(([name, letters]) => [name, letters[index] as RunLetter]),
      ),
    ),
  );
  const last = feeds.at(-1);
  if (last === undefined) throw new Error('no runs');
  return last;
}

/** @returns the address of a component's screen. */
async function findPath(name: string): Promise<string> {
  return `/components/${(await screens.find(name)).id}`;
}

/** Makes some checks those that watch a component, without a screen. */
async function watch(name: string, ...checkNames: readonly string[]): Promise<void> {
  const { id } = await screens.find(name);
  const checks = checkNames.map((checkName) => ({ checkName, fixedStatus: null }));
  await screens.content.componentChecks.setChecks(screens.asMember('owner'), id, checks);
}

/** @returns the checks that watch a component. */
async function listChecks(name: string): Promise<IWatchingCheck[]> {
  const { id } = await screens.find(name);
  const checks = await screens.content.componentChecks.list('page');
  return checks
    .filter(({ componentId }) => componentId === id)
    .map(({ checkName, fixedStatus }) => ({ checkName, fixedStatus }));
}

/** Ticks checks in the open form, and sends it. */
function sendTicks(
  html: string,
  ticks: Readonly<Record<string, ComponentStatus | ''>>,
): Promise<Response> {
  const { path, form } = readSentForm(html, checksForm);
  form.delete('check');
  for (const [name, status] of Object.entries(ticks)) {
    form.append('check', name);
    form.set(`checkStatus-${name}`, status);
  }
  return screens.send(path, form);
}

beforeEach(async () => {
  screens = await ComponentScreens.open({ monitorHistory: [store] });
});

afterEach(async () => {
  await screens.close();
});

describe('the checks that watch a component (F50, task 1763)', () => {
  it('offers the checks that nobody has given to a component, and saves the ticked ones at once', async () => {
    await keepFeeds(record({ login: 'ppp', payments: 'ppf', reports: 'ppp' }));
    await watch('Reports', 'reports');
    const path = await findPath('Payments API');
    const html = await screens.openScreen(path);
    const [own, others] = html.split('<details class="check-others">');
    expect(own).toContain('value="login"');
    expect(own).toContain('value="payments"');
    expect(own).not.toContain('value="reports"');
    expect(readWords(others ?? '')).toContain('1 check of another component');
    expect(readWords(others ?? '')).toContain('Watches Reports');

    const answer = await sendTicks(html, {
      login: '',
      payments: ComponentStatus.degradedPerformance,
    });

    const after = await screens.follow(answer);
    expect(readWords(after)).toContain(`${checkWords.saved} ${checkWords.savedText}`);
    expect(readSentForm(after, checksForm).form.getAll('check')).toEqual(['login', 'payments']);
    expect(after).not.toContain(checkWords.free);
    expect(await listChecks('Payments API')).toEqual([
      { checkName: 'login', fixedStatus: null },
      { checkName: 'payments', fixedStatus: ComponentStatus.degradedPerformance },
    ]);
    expect(await listChecks('Reports')).toHaveLength(1);

    expect((await sendTicks(after, {})).status).toBe(303);
    expect(await listChecks('Payments API')).toEqual([]);
  });

  it('says how each check stands, in the time zone of the page', async () => {
    screens.access.clock.advance(recordingStartMs - screens.access.clock.now().getTime());
    await keepFeeds(
      record({ slow: 'pps', broken: 'pff', fine: 'ppp', skipped: 'ppk' }, 'london'),
      record({ broken: 'ppp', fine: 'ppp' }, 'paris'),
    );
    await watch('Payments API', 'gone');
    const { components } = screens.content;
    const [payments] = await components.list('page');
    const signedIn = await screens.access.signIn(MemberRole.editor);
    const send = await screens.access.openAdmin({ monitorHistory: [store] });
    const answer = await send({ path: `/components/${payments?.id ?? ''}`, cookie: signedIn });
    const words = readWords(await answer.text());

    expect(words).toContain('broken Failing at london since 09:59');
    expect(words).toContain('slow Slow since 10:00');
    expect(words).toContain('skipped Cannot run since 10:00');
    expect(words).toContain('fine Passing');
    expect(words).toContain(`gone ${checkWords.missing}`);

    screens.access.clock.advance(10 * minuteMs);
    const later = await send({ path: `/components/${payments?.id ?? ''}`, cookie: signedIn });
    expect(readWords(await later.text())).toContain(`broken ${checkWords.silent}`);
  });

  it('shows the ticks again when somebody else changed the component first', async () => {
    await keepFeeds(record({ login: 'ppp', payments: 'ppp' }));
    const html = await screens.openScreen(await findPath('Payments API'));
    await watch('Payments API', 'payments');

    const answer = await sendTicks(html, { login: ComponentStatus.majorOutage });

    expect(answer.status).toBe(409);
    const again = await answer.text();
    expect(readWords(again)).toContain(checkWords.notSaved);
    const { form } = readSentForm(again, checksForm);
    expect(form.getAll('check')).toEqual(['login']);
    expect(form.get('checkStatus-login')).toBe('major_outage');
    expect(await listChecks('Payments API')).toEqual([
      { checkName: 'payments', fixedStatus: null },
    ]);

    expect((await sendTicks(again, { login: '' })).status).toBe(303);
    expect(await listChecks('Payments API')).toEqual([{ checkName: 'login', fixedStatus: null }]);
  });

  it('refuses a status that is no trouble', async () => {
    await keepFeeds(record({ login: 'ppp' }));
    const html = await screens.openScreen(await findPath('Payments API'));
    expect((await sendTicks(html, { login: ComponentStatus.operational })).status).toBe(400);
  });

  it('shows a viewer the checks without a form', async () => {
    await keepFeeds(record({ login: 'ppp', payments: 'ppp' }));
    await watch('Payments API', 'login');
    const path = await findPath('Payments API');
    const html = await screens.openScreen(path, MemberRole.viewer);
    expect(html).not.toContain(checksForm);
    expect(readWords(html)).toContain(`${checkWords.title} login`);
    expect(html).not.toContain('payments');
  });

  it('says where to connect a monitor, and that a history in D1 has no feed', async () => {
    const path = await findPath('Payments API');
    expect(readWords(await screens.openScreen(path))).toContain(checkWords.noFeedTitle);

    const send = await screens.access.openAdmin();
    const cookie = await screens.access.signIn(MemberRole.editor);
    const words = readWords(await (await send({ path, cookie })).text());
    expect(words).toContain(checkWords.notConnected);
    expect(words).toContain('Cloudflare D1');
  });
});
