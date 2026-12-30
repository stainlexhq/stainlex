import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { IPageAssets } from '../../packages/status/src/interfaces/i-page-assets.js';
import type { IPageScript } from '../../packages/status/src/interfaces/i-page-script.js';
import { PageScriptService } from '../../packages/status/src/services/page-script.service.js';
import { createStatusPageServices } from '../../packages/status/src/status-page.module.js';
import { createGoodDayModel } from '../../packages/status/src/test-support/front-page-models.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { StatusPageReader } from './status-page-reader.ts';
import { StatusPageStage } from './status-page-stage.ts';

/** @returns the page without its one script. */
function removeScript(html: string): string {
  const [before = '', script = '', ...others] = html.split('<script ');
  expect(script).toContain('</script>');
  expect(others).toEqual([]);
  return before + script.slice(script.indexOf('</script>') + '</script>'.length);
}

/**
 * F50, task 1737: the status page's script in a real browser, on the front page as it is drawn, behind a CDN that is 30 seconds
 * late. Its timing rules by themselves are in `packages/status/src/browser/page-freshness.spec.ts`.
 */

const browserPath = findBrowser();

/** 09:44 in New York, the page's zone. */
const morning = '2026-12-29T14:44:00.000Z';

const hour = 3600;

const healthy = 'All systems operational';
const affected = 'Payments API and one more component are affected';

/** The part of the announcement a screen reader hears. */
const announcement = "document.querySelector('[data-status-announce]').textContent";

const isSkipped = browserPath === null && !isCi;

/** Half an hour in steps of two seconds takes some seconds of the test's own, and more on a loaded machine. */
const options = { skip: isSkipped, timeout: 90_000 };

/** What the page's script does with a list of other status pages (F50, task 1856). */
function testLinkedStates(
  getStage: () => StatusPageStage,
  getReader: () => StatusPageReader,
): void {
  it('takes every linked state away when the page is out of date', async () => {
    const readList = (): Promise<string[]> =>
      getReader().evaluate(
        `[...document.querySelectorAll('.linked-page')].map((line) => line.innerText.replace(/\\s+/g, ' ').trim())`,
      );
    const readTop = (): Promise<string> =>
      getReader().evaluate(
        `document.querySelector('.status-hero').innerText.replace(/\\s+/g, ' ').trim()`,
      );
    getStage().publish('hub-trouble', 8);
    await getReader().open();
    const linesBefore = await readList();
    const topBefore = await readTop();
    expect(linesBefore).toContain('Larkmoor Payouts Since 13:48 Partial outage');
    expect(linesBefore).toContain('Larkmoor Checkout Operational');
    expect(topBefore).toMatch(/^Larkmoor Payouts and one more are affected .* Since 13:48$/);

    getStage().writer = null;
    await getReader().wait(590);
    expect(await readList()).toEqual(linesBefore);
    await getReader().wait(30);

    expect(await getReader().readNotice()).toContain('This page may be out of date.');
    const lines = await readList();
    expect(lines).toHaveLength(23);
    expect(lines.filter((line) => !/^Larkmoor [A-Z][a-z ]+ No information$/.test(line))).toEqual([
      // When it last answered is still true.
      'Larkmoor Terminal No answer since 14:02. Before that: operational No information',
    ]);
    expect(await readTop()).toBe('No current information Open one to see how it is.');
    expect(await getReader().evaluate("document.querySelector('main').innerText")).not.toMatch(
      /Operational|outage|Degraded|report no trouble|once a minute/,
    );

    getStage().writer = 'admin';
    await getReader().wait(110);
    expect(await readList()).toEqual(linesBefore);
    expect(await readTop()).toBe(topBefore);
  });

  it('takes the old headline out of the title of the tab too, and brings it back', async () => {
    const readTitle = (): Promise<string> => getReader().evaluate('document.title');
    getStage().publish('hub-ok', 8);
    await getReader().open();
    const title = await readTitle();
    expect(title).toMatch(/^All systems operational \| /);

    getStage().writer = null;
    await getReader().wait(620);
    expect(await readTitle()).toMatch(/^No current information \| /);

    getStage().writer = 'admin';
    await getReader().wait(110);
    expect(await readTitle()).toBe(title);

    // A newer page brings a title of its own.
    getStage().publish('hub-unknown', 9);
    await getReader().wait(110, "document.title.startsWith('22')");
    expect(await readTitle()).toMatch(/^22 of 23 operational \| /);
    getStage().writer = null;
    await getReader().wait(620);
    expect(await readTitle()).toMatch(/^No current information \| /);
  });

  it('keeps what a page says of its own components, and takes back what it says of a supplier', async () => {
    getStage().publish('page-suppliers', 8);
    await getReader().open();
    const readLede = (): Promise<string> =>
      getReader().evaluate("document.querySelector('.status-lede').innerText.trim()");
    expect(await readLede()).toContain('Coastline Mail, a service listed below, reports');
    getStage().writer = null;
    await getReader().wait(620);

    expect(await readLede()).toBe('All 7 components of Larkmoor are working.');
    expect(await getReader().readHeadline()).toBe(healthy);
  });

  it('announces the headline of a hub alone, and not what stands hidden beside it', async () => {
    getStage().publish('hub-ok', 8);
    await getReader().open();
    getStage().publish('hub-unknown', 9);
    await getReader().wait(110, `${announcement} !== ''`);

    expect(await getReader().evaluate(announcement)).toBe('Page updated. 22 of 23 operational');
  });
}

describe("the status page's script (F50, task 1737)", options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let script: IPageScript;
  let assets: IPageAssets;
  let stage: StatusPageStage;
  let reader: StatusPageReader;
  const getStage = (): StatusPageStage => stage;
  const getReader = (): StatusPageReader => reader;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    script = await new PageScriptService().createPageScript();
    assets = await createStatusPageServices().assets.createAssets(createGoodDayModel().page);
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-page-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    await openStage(morning);
    stage.publish('page-ok', 7);
  });

  afterEach(async () => {
    await reader.forgetClock();
    await browser.goTo('about:blank');
    await stage.close();
  });

  /** Sets up an empty store at a time. */
  async function openStage(startsAt: string): Promise<void> {
    stage = new StatusPageStage(startsAt, script, assets);
    await stage.open();
    reader = new StatusPageReader(browser, stage);
  }

  describe('an incident starts', () => {
    it('ends on the new page behind a CDN that is 30 seconds late', async () => {
      await reader.open();
      await reader.wait(56);
      // The CDN takes the old page a moment before the new one is there, and `live.json` is not cached.
      stage.keepCopy('/');
      stage.publish('page-incident', 8);
      const publishedAt = stage.now;

      const seconds = await reader.wait(
        120,
        `document.querySelector('h1').textContent === '${affected}'`,
      );

      expect(await reader.readHeadline()).toBe(affected);
      // Up to a minute until it is noticed, 30 seconds of the CDN, and ten until the next try.
      expect(seconds).toBeGreaterThanOrEqual(30);
      expect(seconds).toBeLessThanOrEqual(100);
      expect(stage.countRequests('/', publishedAt)).toBeLessThanOrEqual(5);
      expect(await reader.evaluate('document.title')).toBe(`${affected} | Larkmoor status`);
      expect(await reader.evaluate('document.documentElement.dataset.statusSerial')).toBe('8');
      expect(await reader.readNotice()).toBe('');

      const caughtUpAt = stage.now;
      await reader.wait(300);
      expect(stage.countRequests('/', caughtUpAt + 1)).toBe(0);
    });

    it('announces a change politely', async () => {
      await reader.open();
      await reader.evaluate("document.querySelector('#email').focus()");
      stage.publish('page-incident', 8);
      await reader.wait(110, `${announcement} !== ''`);

      expect(await reader.evaluate(announcement)).toBe(`Page updated. ${affected}`);
      expect(
        await reader.evaluate(
          "[...document.querySelectorAll('[data-status-announce], .status-notice')]" +
            ".map((element) => element.closest('[role]').getAttribute('role'))",
        ),
      ).toEqual(['status', 'status', 'status']);
      expect(await reader.evaluate('document.activeElement.id')).toBe('email');

      // The same page under a new number, as after a change that is not on it: nothing to say.
      await reader.evaluate(
        `void (document.querySelector('[data-status-announce]').textContent = '')`,
      );
      stage.publish('page-incident', 9);
      await reader.wait(110);
      expect(await reader.evaluate('document.documentElement.dataset.statusSerial')).toBe('9');
      expect(await reader.evaluate(announcement)).toBe('');
    });

    it('leaves the place, the focus, the lists and what was typed as they were', async () => {
      await reader.open();
      await reader.evaluate(`(() => {
        const query = (key) => document.querySelector('[data-status-key="' + key + '"]');
        query('group:payments').open = false;
        document.querySelector('.uptime-words').open = true;
        document.querySelector('#only-parts').click();
        query('choice:refunds').querySelector('input').click();
        const email = document.querySelector('#email');
        email.value = 'ana@example.com';
        email.scrollIntoView({ block: 'center' });
        email.focus({ preventScroll: true });
        window.marks = { email, top: email.getBoundingClientRect().top };
      })()`);
      stage.publish('page-incident', 8, (html) =>
        // A new part in front of the ticked one.
        html.replace(
          '<label class="choice" data-status-key="choice:payments-api">',
          '<label class="choice" data-status-key="choice:cards"><input type="checkbox" name="part" value="Cards">' +
            'Cards</label>\n$&',
        ),
      );
      await reader.wait(110, `document.querySelector('h1').textContent === '${affected}'`);

      expect(await reader.readHeadline()).toBe(affected);
      expect(
        await reader.evaluate(`({
          isSameField: document.querySelector('#email') === marks.email,
          typed: marks.email.value,
          isFocused: document.activeElement === marks.email,
          moved: Math.round(marks.email.getBoundingClientRect().top - marks.top),
          closed: document.querySelector('[data-status-key="group:payments"]').open,
          opened: document.querySelector('.uptime-words').open,
          ticked: [...document.querySelectorAll('.subscribe input:checked')].map((input) => input.value),
        })`),
      ).toEqual({
        isSameField: true,
        typed: 'ana@example.com',
        isFocused: true,
        moved: 0,
        closed: false,
        opened: true,
        ticked: ['some', 'Refunds'],
      });
      expect(await reader.evaluate('document.documentElement.style.overflowAnchor')).toBe('');
      // Nor does it move a moment later, when the browser's own correction would come.
      await reader.evaluate(
        'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
      );
      expect(
        await reader.evaluate('Math.round(marks.email.getBoundingClientRect().top - marks.top)'),
      ).toBe(0);
    });

    it('opens a closed list that has trouble now, and becomes the very page that was published', async () => {
      const closeGroup = (html: string): string =>
        html.replace(/(data-status-key="group:payments") open/, '$1');
      stage.publish('page-ok', 8, closeGroup);
      await reader.open();
      stage.publish('page-incident', 9);
      await reader.wait(110, `document.querySelector('h1').textContent === '${affected}'`);

      expect(
        await reader.evaluate(
          'document.querySelector(\'[data-status-key="group:payments"]\').open',
        ),
      ).toBe(true);
      const isSame = `fetch('/').then((response) => response.text()).then((html) => {
        const next = new DOMParser().parseFromString(html, 'text/html');
        return ['header', 'main', 'footer', 'svg'].map((name) =>
          document.body.querySelector(name).isEqualNode(next.body.querySelector(name)));
      })`;
      expect(await reader.evaluate(isSame)).toEqual([true, true, true, true]);
    });

    it("keeps the team's own style after ours when only ours is new", async () => {
      const ours = `<link rel="stylesheet" href="/${assets.styleKey}">`;
      const own = '<link rel="stylesheet" href="/own.css">';
      stage.storeFile('/own.css', '.status-hero { min-height: 999px; }');
      stage.publish('page-ok', 8, (html) => html.replace(ours, `${ours}${own}`));
      await reader.open();
      stage.storeFile('/new.css', '.status-hero { min-height: 1234px; }');
      stage.publish('page-ok', 9, (html) =>
        html.replace(ours, `<link rel="stylesheet" href="/new.css">${own}`),
      );
      await reader.wait(110, "document.documentElement.dataset.statusSerial === '9'");

      expect(
        await reader.evaluate(`[
          getComputedStyle(document.querySelector('.status-hero')).minHeight,
          [...document.querySelectorAll('link[rel=stylesheet]')].map((link) => link.getAttribute('href')),
        ]`),
      ).toEqual(['999px', ['/new.css', '/own.css']]);
    });

    it('waits for a new style before it shows a page that needs it', async () => {
      await reader.open();
      stage.storeFile('/new.css', '.status-hero { min-height: 1234px; }');
      stage.publish('page-incident', 8, (html) => html.replace(`/${assets.styleKey}`, '/new.css'));
      await reader.wait(110, `document.querySelector('h1').textContent === '${affected}'`);

      expect(
        await reader.evaluate(`[
          document.querySelector('.status-hero').offsetHeight >= 1234,
          [...document.querySelectorAll('link[rel=stylesheet]')].map((link) => link.getAttribute('href')),
        ]`),
      ).toEqual([true, ['/new.css']]);
    });

    it('asks no more once an event is over and its page is final', async () => {
      await reader.open();
      stage.publish('page-incident', 'final');
      await reader.wait(110, `document.querySelector('h1').textContent === '${affected}'`);
      const endedAt = stage.now;
      stage.writer = null;
      await reader.wait(900);

      expect(await reader.readHeadline()).toBe(affected);
      expect(stage.requests.filter(({ at }) => at > endedAt)).toEqual([]);
      expect(await reader.readNotice()).toBe('');
    });
  });

  describe('nobody confirms the page', () => {
    it('says the page may be out of date after ten minutes', async () => {
      await reader.open();
      stage.writer = null;

      await reader.wait(590);
      expect(await reader.readNotice()).toBe('');
      await reader.wait(30);
      expect(await reader.readNotice()).toBe(
        'This page may be out of date. Last confirmed 09:44 EST.',
      );

      stage.writer = 'admin';
      await reader.wait(110);
      expect(await reader.readNotice()).toBe('');
    });

    it('says so at once on a page opened long after', async () => {
      stage.writer = null;
      stage.now += 20 * hour * 1000;
      await reader.open();

      expect(await reader.readNotice()).toBe(
        'This page may be out of date. Last confirmed 29 Dec, 09:44 EST.',
      );
    });

    it('says updated by hand when the CLI wrote last', async () => {
      stage.writer = 'cli';
      stage.publish('page-incident', 8);
      stage.writer = null;
      await reader.open();
      const notice = 'Updated by hand at 09:44 EST. Automatic updates are paused.';

      expect(await reader.readNotice()).toBe(notice);
      await reader.wait(1200);
      expect(await reader.readNotice()).toBe(notice);
    });
  });

  testLinkedStates(getStage, getReader);

  describe('something cannot be read', () => {
    it('says so after three failed reads', async () => {
      await reader.open();
      stage.faults.set('/live.json', 'error');
      const failedSince = stage.now;

      await reader.wait(300, "document.querySelector('.status-notice').offsetHeight > 0");

      expect(stage.countRequests('/live.json', failedSince + 1)).toBe(3);
      expect(await reader.readNotice()).toBe(
        'This page may be out of date. Last confirmed 09:44 EST.',
      );
    });

    it('takes neither an error nor the sign-in page of a network for news', async () => {
      await reader.open();
      for (const fault of ['error', 'sign-in page'] as const) {
        stage.faults.set('/live.json', fault);
        stage.faults.set('/', fault);
        await reader.wait(240);

        expect(await reader.readHeadline()).toBe(healthy);
        expect(await reader.readNotice()).toContain('This page may be out of date.');
        stage.faults.clear();
        await reader.wait(80);
        expect(await reader.readNotice()).toBe('');
      }
    });

    it('still finds the news when only live.json is missing', async () => {
      await reader.open();
      stage.faults.set('/live.json', 'error');
      stage.publish('page-incident', 8);
      await reader.wait(260);

      expect(await reader.readHeadline()).toBe(affected);
      expect(await reader.readNotice()).toContain('This page may be out of date.');
    });

    it('says so after three minutes when only the page cannot be fetched, and asks less often', async () => {
      await reader.open();
      stage.publish('page-incident', 8);
      stage.faults.set('/', 'error');
      await reader.wait(110, "document.querySelector('.status-notice').offsetHeight > 0");
      expect(await reader.readNotice()).toBe('');
      await reader.wait(140);
      expect(await reader.readNotice()).toContain(
        'This page may be out of date. Last confirmed 09:44',
      );

      const slowedAt = stage.now;
      await reader.wait(300);
      expect(stage.countRequests('/', slowedAt)).toBeLessThanOrEqual(5);

      stage.faults.clear();
      await reader.wait(80);
      expect(await reader.readHeadline()).toBe(affected);
      expect(await reader.readNotice()).toBe('');
    });

    it('gives up a request that never ends', async () => {
      await reader.open();
      stage.faults.set('/live.json', 'hanging');
      await reader.wait(230);
      expect(await reader.readNotice()).toContain('This page may be out of date.');

      stage.faults.clear();
      await reader.wait(80);
      expect(await reader.readNotice()).toBe('');
    });

    it('says so offline, and is right again as soon as the network is back', async () => {
      await reader.open();
      const setOffline = async (offline: boolean): Promise<void> => {
        await browser.send('Network.enable', {});
        await browser.send('Network.emulateNetworkConditions', {
          offline,
          latency: 0,
          downloadThroughput: -1,
          uploadThroughput: -1,
        });
      };
      await setOffline(true);
      await reader.wait(200);
      expect(await reader.readNotice()).toContain('This page may be out of date.');

      stage.publish('page-incident', 8);
      stage.keepCopy('/');
      await setOffline(false);
      // No time passes: the browser says that it is online, and that is enough.
      await browser.waitFor(`document.querySelector('h1').textContent === '${affected}'`);
      expect(await reader.readNotice()).toBe('');
    });
  });

  describe('the device', () => {
    it.each([{ isSteadyClockRunning: true }, { isSteadyClockRunning: false }])(
      'shows the news within seconds after a night asleep (%o)',
      async (sleep) => {
        await reader.open();
        await reader.sleep(9 * hour, sleep);
        stage.publish('page-incident', 8);

        await reader.wait(2);

        expect(await reader.readHeadline()).toBe(affected);
        expect(await reader.readNotice()).toBe('');
      },
    );

    it('warns within seconds when it wakes without a network', async () => {
      await reader.open();
      await reader.sleep(20 * hour, { isSteadyClockRunning: false });
      stage.faults.set('/live.json', 'dropped');

      await reader.wait(4);

      expect(await reader.readNotice()).toBe(
        'This page may be out of date. Last confirmed 29 Dec, 09:44 EST.',
      );
    });

    it('asks seldom in the background, and at once when the reader comes back', async () => {
      await reader.open();
      await reader.evaluate('test.setHidden(true)');
      const hiddenAt = stage.now;
      await reader.wait(1800);
      expect(stage.countRequests('/live.json', hiddenAt + 1)).toBeLessThanOrEqual(6);

      // A day in which the browser froze the tab.
      await reader.sleep(24 * hour, { isSteadyClockRunning: true });
      stage.publish('page-incident', 8);
      await reader.evaluate('test.setHidden(false)');

      expect(await reader.readHeadline()).toBe(affected);
      expect(await reader.readNotice()).toBe('');
    });

    it('does not ask again when the reader only looks away for a moment', async () => {
      await reader.open();
      const openedAt = stage.now;
      await reader.wait(10);
      await reader.evaluate('test.setHidden(true)');
      await reader.evaluate('test.setHidden(false)');

      expect(stage.countRequests('/live.json', openedAt + 1)).toBe(0);
    });

    it.each([-5, 5])('is not misled by a clock that is %i hours wrong', async (hours) => {
      await reader.open(hours * hour * 1000);
      await reader.wait(300);
      expect(await reader.readNotice()).toBe('');

      await reader.evaluate(`test.correctClock(${String(-hours * hour * 1000)})`);
      await reader.wait(10);
      expect(await reader.readNotice()).toBe('');

      stage.writer = null;
      await reader.wait(700);
      expect(await reader.readNotice()).toBe(
        'This page may be out of date. Last confirmed 09:49 EST.',
      );
    });

    it('marks a window that has begun', async () => {
      await stage.close();
      await openStage('2027-01-13T09:58:00.000Z');
      stage.publish('page-downtime', 7);
      // By the device's own clock the window ended hours ago.
      await reader.open(5 * hour * 1000);
      const readLabel = async (): Promise<string> =>
        reader.evaluate<string>(
          `[...document.querySelectorAll('[data-status-key="event:webhook-address"] .state')]` +
            ".filter((label) => label.offsetHeight > 0).map((label) => label.textContent).join(' | ')",
        );

      expect(await readLabel()).toBe('Scheduled');
      await reader.wait(140);
      expect(await readLabel()).toBe('Planned window now');
      await reader.wait(1800);
      expect(await readLabel()).toBe('Scheduled');
    });
  });

  describe('the page itself', () => {
    it("runs under the page's own content policy, on the browser's own clocks", async () => {
      await reader.open();
      expect(await reader.evaluate('test.refused')).toEqual([]);

      await reader.forgetClock();
      stage.writer = null;
      stage.now += hour * 1000;
      await browser.goTo('about:blank');
      await browser.goTo(stage.address);
      await browser.waitFor("document.querySelector('[data-status-notice=old]').offsetHeight > 0");
      expect(await reader.readNotice()).toContain('This page may be out of date.');
    });

    it('works in full without the script', async () => {
      await reader.forgetClock();
      stage.publish('page-incident', 8, removeScript);
      await browser.goTo('about:blank');
      await browser.goTo(stage.address);

      expect(await reader.readHeadline()).toBe(affected);
      expect(await reader.readNotice()).toBe('');
      expect(await reader.evaluate("document.querySelector('footer').textContent")).toContain(
        'That is when the text last changed, not when it was last checked.',
      );
    });
  });
});
