import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { IStatusImportJsonReport } from '../../apps/cli/src/interfaces/i-status-import-json-report.js';
import type { IJsonObject } from '../../packages/status-server/src/interfaces/i-json-value.js';
import {
  type IInstatusAccount,
  instatusStandInKey,
} from '../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import type { IStandInAnswer } from '../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { instatusTestHosts } from './f50-instatus-certificate.ts';
import {
  createFullAccount,
  draftWords,
  hiddenComponent,
  InstatusStage,
  strayCall,
} from './f50-instatus-stage.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';

/**
 * F50, task 1910: the move from Instatus as a person makes it, with the built command line, a browser, and stand-ins for Instatus's API
 * and for its public page over HTTPS. It asks once in three seconds, as the real one wants, so each reading takes some minutes, and the
 * two walks go side by side.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 840_000 };

const readingLimits = { timeout: 300_000, interval: 1_000 };

const publishingLimits = { timeout: 60_000, interval: 500 };

/** What a failing question is answered with, each once, by a part of its path. */
const troubles: ReadonlyArray<readonly [string, IStandInAnswer, waitMs: number]> = [
  [
    '/incidents?',
    { status: 429, headers: { 'Retry-After': '5' }, body: { error: { code: 'rate_limited' } } },
    5_000,
  ],
  ['/templates?', { status: 500, body: { error: { message: 'Something went wrong.' } } }, 10_000],
];

/** The tables that an import writes. */
const contentTables = [
  ...['page', 'componentGroup', 'component', 'incident', 'incidentUpdate', 'template'],
  ...['subscriber', 'subscriberComponent', 'suppression', 'importedRow'],
];

/** @returns what an import brings or leaves, counted from what Instatus holds, in the words of the report. */
function describeNumbers(account: IInstatusAccount): string[] {
  const components = account.components
    .flatMap((one) => [one, ...(one.children as readonly IJsonObject[])])
    .filter(({ isParent }) => isParent !== true);
  const isPublic = ({ visibilityState }: IJsonObject): boolean => visibilityState === 'PUBLISHED';
  const incidentCount = account.incidents.filter(isPublic).length;
  return [
    `${String(components.length - account.unlistedIds.length)} components`,
    `${String(incidentCount)} incidents`,
    `${String(account.incidents.length - incidentCount)} incidents that your page does not show`,
    `${String(account.unlistedIds.length)} component that your page does not show`,
    `${String(account.templates.length)} templates`,
    `${String(account.people?.length)} email subscribers`,
    ...['1 postmortem', '1 postmortem that we could not find on your public page'],
    '1 general notice',
  ];
}

/** Checks that nothing private is anywhere in the public store, whatever the file, and that what is public is. */
async function expectNothingPrivate({ instatus, store }: InstatusStage): Promise<void> {
  const { account } = instatus;
  const isPrivate = ({ visibilityState }: IJsonObject): boolean => visibilityState !== 'PUBLISHED';
  const words = [
    ...account.incidents.filter(isPrivate).flatMap(({ id, name }) => [id, name] as string[]),
    ...['Only the team may read this', hiddenComponent.id, hiddenComponent.name],
    ...[draftWords, 'cm0draft', 'Moving the buoy', '@example.com', instatusStandInKey],
  ];
  const files = [...(await store.readAll())].map(
    ([key, body]) => [key, Buffer.from(body).toString('utf8')] as const,
  );
  const found = files.flatMap(([key, text]) =>
    words.filter((word) => `${key}\n${text}`.includes(word)).map((word) => `${word} in ${key}`),
  );
  expect(found).toEqual([]);
  const telling = files.filter(([, text]) => text.includes('South rope loose'));
  const keys = telling.map(([key]) => key);
  expect(keys).toEqual(
    expect.arrayContaining(['index.html', 'history.rss', 'history.atom', 'api/v2/summary.json']),
  );
}

/** Checks that nobody was written to, and that no call has left this machine or taken the key along. */
function expectNothingSent(stage: InstatusStage): void {
  const { log, mail, publicPage } = stage;
  expect(mail.takenCount).toBe(0);
  expect(stage.query('SELECT * FROM delivery')).toEqual([]);
  expect(publicPage.sentKeys).toEqual([]);
  expect(log).not.toContain(strayCall);
}

/** Checks that the key is in no file of the server and in no line of it. */
async function expectNoKey({ log, place }: InstatusStage): Promise<void> {
  const files = ['status.sqlite', 'status.sqlite-wal'].map((name) =>
    readFile(join(place.folder, name), 'latin1').catch(() => ''),
  );
  expect((await Promise.all(files)).join('') + log).not.toContain(instatusStandInKey);
}

/** @returns everything that an import can write. */
function readContent(stage: InstatusStage): object[][] {
  return contentTables.map((table) =>
    stage.query<object>(`SELECT * FROM "${table}" ORDER BY 1, 2`),
  );
}

/** @returns who gets emails, by the name in their address. */
function listPeople(stage: InstatusStage): string[] {
  return stage
    .query<{ address: string }>("SELECT address FROM subscriber WHERE state = 'active' ORDER BY 1")
    .map(({ address }) => address.replace('@example.com', ''));
}

/** Takes somebody off the list at Instatus. */
function removePerson({ instatus: { account } }: InstatusStage, name: string): void {
  account.people = account.people?.filter(({ id }) => id !== name) ?? null;
}

describe('the import from Instatus (F50, task 1910)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let screens: InstatusStage;
  let host: InstatusStage;

  /** Waits until the open screen says something, without loading it again. */
  async function waitForWords(words: string): Promise<void> {
    await vi.waitFor(
      async () => expect(await browser.evaluate('document.body.innerText')).toContain(words),
      readingLimits,
    );
  }

  /** @returns the titles of all lines of the report that is open. */
  function readTitles(): Promise<string[]> {
    return browser.evaluate<string[]>(
      "[...document.querySelectorAll('main .row-title')].map((one) => one.textContent.trim())",
    );
  }

  /** Presses the one button of a screen. */
  async function pressButton(): Promise<void> {
    await browser.evaluate("document.querySelector('.form-send button').click()");
  }

  /** @returns the public page as a web server over the folder gives it. */
  async function readPublicPage(stage: InstatusStage): Promise<string> {
    const file = await stage.store.readPublic('index.html');
    return file === null ? '' : Buffer.from(file.body).toString('utf8');
  }

  /** Reads the account once more, from the last report on. */
  async function readAgain(): Promise<void> {
    await browser.goTo(`${screens.address}/import`);
    await browser.evaluate(`document.querySelector('a[href="/import?again=yes"]').click()`);
    await waitForWords('API key of Instatus');
    await screens.sendKey(browser, instatusStandInKey);
    await waitForWords('What comes over');
  }

  /** Gives the first component another name, as somebody of the team does. */
  async function renameFirstComponent(name: string): Promise<void> {
    await browser.goTo(`${screens.address}/components`);
    await browser.evaluate(`document.querySelector('a.row-title[href^="/components/"]').click()`);
    await browser.waitFor(`document.querySelector('[name="name"]')`);
    await browser.evaluate(`(() => {
      const field = document.querySelector('[name="name"]');
      field.value = ${JSON.stringify(name)};
      field.form.querySelector('.form-send button').click();
    })()`);
  }

  beforeAll(async () => {
    if (browserPath === null) throw new Error('no Chrome or Edge on this machine');
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-instatus-browser-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    const account = createFullAccount();
    account.pages = account.pages.map((page) => ({
      ...{ ...page, customDomain: instatusTestHosts.team },
    }));
    screens = await InstatusStage.open(account);
    await screens.signIn(browser);
    screens.passTestEmail();
    host = await InstatusStage.open(createFullAccount());
    host.passTestEmail();
  }, 180_000);

  afterAll(async () => {
    await browser.close();
    await screens.close();
    await host.close();
    // On a busy machine the parts of a browser that was open for so long end well after it, and hold its files until then.
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 25, retryDelay: 200 });
  }, 180_000);

  it.concurrent(
    'moves a page by the screens, up to the day of the switch and after it',
    async () => {
      const { instatus, publicPage, store } = screens;
      const waiting = [...troubles];
      const asked: Array<readonly [path: string, atMs: number]> = [];
      instatus.onRequest = (path): void => void asked.push([path, Date.now()]);
      instatus.answerFirst = (path): IStandInAnswer | null => {
        const place = waiting.findIndex(([part]) => path.includes(part));
        return place < 0 ? null : (waiting.splice(place, 1)[0]?.[1] ?? null);
      };

      await browser.evaluate(`document.querySelector('a[href="/import?from=instatus"]').click()`);
      await waitForWords('API key of Instatus');
      await screens.sendKey(browser, 'inst_sk_mistyped');
      await waitForWords('Instatus refused the API key.');
      expect(screens.query('SELECT 1 FROM page')).toEqual([]);

      await screens.sendKey(browser, instatusStandInKey);
      await waitForWords('You can close this window.');
      // The window is closed, and the server goes on.
      await browser.goTo('about:blank').catch(() => undefined);
      await vi.waitFor(() => expect(waiting).toEqual([]), readingLimits);
      await browser.goTo(`${screens.address}/import`);
      await waitForWords('What comes over');
      for (const [part, , waitMs] of troubles) {
        const place = asked.findIndex(([path]) => path.includes(part));
        const [[path, atMs] = ['', 0], [nextPath, nextAtMs] = ['', 0]] = asked.slice(place);
        expect(nextPath).toBe(path);
        expect(nextAtMs - atMs).toBeGreaterThanOrEqual(waitMs);
      }

      expect(await readTitles()).toEqual(expect.arrayContaining(describeNumbers(instatus.account)));
      expect(await readPublicPage(screens)).toBe('');
      await waitForWords('3 people are confirmed at Instatus');
      await browser.evaluate(
        `document.querySelector('[name="oldSubscribers"][value="keep"]').click()`,
      );
      await pressButton();
      await waitForWords('Larkmoor is imported');
      await vi.waitFor(
        async () => expect(await readPublicPage(screens)).toContain('South rope loose'),
        publishingLimits,
      );
      expect(await readPublicPage(screens)).not.toContain('All systems operational');
      expect(await readPublicPage(screens)).not.toMatch(/instatus/iu);
      expect([...(await store.readAll()).keys()].filter((key) => key.endsWith('.png'))).not.toEqual(
        [],
      );
      expect(listPeople(screens)).toEqual(['ada', 'bob', 'cyd']);
      await expectNothingPrivate(screens);
      expectNothingSent(screens);

      await renameFirstComponent('Named here');
      await vi.waitFor(
        async () => expect(await readPublicPage(screens)).toContain('Named here'),
        publishingLimits,
      );

      // The day of the switch: the domain of the team leads here, and one person has left there meanwhile.
      publicPage.ownPage = store;
      publicPage.requests.length = 0;
      removePerson(screens, 'bob');
      await readAgain();
      const hosts = [instatusTestHosts.team, instatusTestHosts.instatus];
      expect(publicPage.requests.slice(0, 2)).toEqual(hosts.map((one) => `${one}/components.json`));
      const secondTitles = await readTitles();
      expect(secondTitles).toContain('1 person who left');
      expect(secondTitles).toContain('1 component that your page does not show');
      await pressButton();
      await waitForWords('What to look at');
      const second = await browser.evaluate<string>('document.body.innerText');
      expect(second).toContain('Somebody changed it here');
      expect(second).toContain('1 person who left');
      expect(listPeople(screens)).toEqual(['ada', 'cyd']);
      expect(await readPublicPage(screens)).toContain('Named here');

      const before = readContent(screens);
      await readAgain();
      await pressButton();
      await waitForWords('Nothing is new since the last import.');
      expect(readContent(screens)).toEqual(before);
      await expectNothingPrivate(screens);
      expectNothingSent(screens);
      await expectNoKey(screens);
    },
  );

  it.concurrent('does the same by the command', async () => {
    const { instatus } = host;
    /** Runs the command with the key. @returns its JSON. */
    const runImport = async (...args: readonly string[]): Promise<IStatusImportJsonReport> => {
      const printed = await host.run(['import', 'instatus', ...args, '--format', 'json'], {
        INSTATUS_API_KEY: instatusStandInKey,
      });
      expect(printed).not.toContain(instatusStandInKey);
      return JSON.parse(printed) as IStatusImportJsonReport;
    };
    await expect(
      host.run(['import', 'instatus'], { INSTATUS_API_KEY: 'inst_sk_mistyped' }),
    ).rejects.toThrow('Instatus refused the API key.');

    const plan = await runImport('--dry-run');
    expect(plan).toMatchObject({ isRecorded: false, source: 'instatus', pageName: 'Larkmoor' });
    expect(plan.question?.title).toBe('3 people are confirmed at Instatus');
    expect(plan.lines.map(({ title }) => title)).toEqual(
      expect.arrayContaining(describeNumbers(instatus.account)),
    );
    expect(host.query('SELECT 1 FROM page')).toEqual([]);

    instatus.paths.length = 0;
    expect((await runImport('--old-subscribers', 'keep')).isRecorded).toBe(true);
    // It went on from what the dry run had read.
    expect(instatus.paths.filter((path) => path.includes('/incidents'))).toEqual([]);
    await vi.waitFor(
      async () => expect(await readPublicPage(host)).toContain('South rope loose'),
      publishingLimits,
    );
    expect(listPeople(host)).toEqual(['ada', 'bob', 'cyd']);
    await expectNothingPrivate(host);

    removePerson(host, 'bob');
    const second = await runImport();
    expect(second.added).toMatchObject([{ title: '1 person who left', count: 1 }]);
    expect(second.refreshed).toEqual([]);
    expect(listPeople(host)).toEqual(['ada', 'cyd']);

    const before = readContent(host);
    expect(await runImport()).toMatchObject({ added: [], refreshed: [] });
    expect(readContent(host)).toEqual(before);
    await expectNothingPrivate(host);
    expectNothingSent(host);
    await expectNoKey(host);
  });
});
