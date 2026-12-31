import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createStatusModule } from '../../packages/status/src/status.module.js';
import { AccessCheck, windows } from './access-check.ts';
import { isCi } from './docs-site-e2e-support.ts';
import { servePublicFiles } from './f50-security-stage.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { openFilledAdmin } from './status-access-tour.ts';
import type { AdminVisitor, FieldValues } from './status-access-visitor.ts';
import type { StatusAdminStage } from './status-admin-stage.ts';

/**
 * F50, task 1776: where the focus is after an act and after an error, and what a screen reader is told while somebody fills
 * in a form. That each screen passes the rules is in `f50-accessibility.e2e.spec.ts`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 120_000 };

/** The element with the focus, by its id or its class. */
const focused =
  "document.activeElement.id || document.activeElement.className || document.activeElement.localName + '[' + document.activeElement.name + ']'";

/** Notes every change of a part that a screen reader reads out. */
const listenToNews = `(() => {
  window.news = [];
  for (const part of document.querySelectorAll('[aria-live], [role=status], [role=alert]')) {
    const tell = () => news.push(part.innerText.trim().replace(/\\s+/g, ' '));
    new MutationObserver(tell).observe(part, { childList: true, characterData: true, subtree: true, attributeFilter: ['hidden'] });
  }
})()`;

describe('everyone can fill in the forms of the admin (F50, task 1776)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let check: AccessCheck;
  let stage: StatusAdminStage;
  let visitor: AdminVisitor;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-forms-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    check = new AccessCheck(browser);
    await browser.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/London' });
    ({ stage, visitor } = await openFilledAdmin(browser));
  });

  afterAll(async () => {
    await browser.close();
    await stage.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    await check.setWindow(windows.phone);
  });

  /** Fills in the form of new downtime, and gives what a screen reader is told of it. */
  async function readNews(values: FieldValues): Promise<string[]> {
    await browser.evaluate('news.length = 0');
    await visitor.fill('form[data-downtime] .button', values);
    return browser.evaluate<string[]>('Promise.resolve().then(() => news)');
  }

  it('puts the focus on what was done, and goes on from there', async () => {
    const { id } = await stage.screens.find('Dashboard');
    await visitor.open('/components');

    await visitor.submit(`button[value="${id}"]`, { [`status-${id}`]: 'degraded_performance' });

    await browser.waitFor("document.activeElement.className === 'message'");
    expect(await browser.evaluate('document.activeElement.innerText')).toContain(
      'Dashboard: Degraded performance.',
    );
    await check.press('Tab');
    expect(await browser.evaluate("document.activeElement.closest('main') !== null")).toBe(true);
  });

  it('puts the focus on the first error, which the field names', async () => {
    const send = 'form[data-downtime] .form-send .button';
    const typed = { name: 'Upgrade', startDate: '10 Jan 2027', startTime: '22:00' };
    const cases: ReadonlyArray<readonly [FieldValues, string, string]> = [
      [{ ...typed, name: '' }, 'name', 'Give it a title.'],
      [{ ...typed, part: true, startDate: 'next week' }, 'startDate', 'is not a date we can read'],
      [typed, 'input[part]', 'Tick at least one component.'],
    ];
    for (const [values, field, words] of cases) {
      await visitor.open('/downtime/new');
      await browser.evaluate('localStorage.clear()');
      await visitor.open('/downtime/new');
      await visitor.submit(send, values);

      expect(await browser.evaluate(focused)).toBe(field);
      const description = await browser.evaluate<string>(`(() => {
        const described = document.activeElement.closest('[aria-describedby]');
        return described.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).innerText).join(' ');
      })()`);
      expect(description).toContain(words);
    }
  });

  it('asks nothing about a time that the script has read back already', async () => {
    await visitor.open('/downtime/new');

    await visitor.submit('form[data-downtime] .form-send .button', {
      ...{ name: 'Upgrade', part: true, startDate: '12 Jan 2027', startTime: '22:00' },
    });

    expect(await browser.evaluate('document.activeElement.innerText')).toContain('Scheduled.');
  });

  it('schedules downtime on a phone with the keyboard alone, and it is on the page', async () => {
    /** Goes on with the Tab key until an element has the focus. */
    const tabTo = async (selector: string): Promise<void> => {
      const isThere = `document.activeElement.matches(${JSON.stringify(selector)})`;
      for (let presses = 0; presses < 60; presses += 1) {
        if (await browser.evaluate<boolean>(isThere)) return;
        await check.press('Tab');
      }
      throw new Error(`the Tab key never came to ${selector}`);
    };
    const type = async (name: string, text: string): Promise<void> => {
      await tabTo(`[name="${name}"]`);
      await browser.send('Input.insertText', { text });
    };
    await visitor.open('/downtime/new');
    expect(await browser.evaluate('innerWidth')).toBe(390);

    await type('name', 'New database disks');
    await tabTo('[name="part"]');
    await check.press('Space');
    const component = await browser.evaluate<string>(
      "document.activeElement.closest('label').innerText.trim()",
    );
    await type('startDate', '14 Jan 2027');
    await type('startTime', '22:00');
    await tabTo('form[data-downtime] .form-send .button');
    await check.press('Enter');
    await browser.waitFor("document.querySelector('.message')?.innerText.includes('Scheduled.')");

    // The pass of the next minute takes it along.
    const { access } = stage.screens;
    const { clock, parts, publishTarget: target, server } = access;
    clock.advance(60_000);
    const publicServer = await servePublicFiles(target);
    try {
      const { port } = publicServer.address() as AddressInfo;
      const publicUrl = `http://127.0.0.1:${String(port)}/`;
      const settings = { pageId: 'page', publicUrl, generator: 'test' };
      await createStatusModule(parts)
        .createPublishPass({ store: server.store, target, isEmergencyFile: null, settings })
        .publish();
      await browser.goTo(publicUrl);
      const shown = await browser.evaluate<string>('document.body.innerText');
      expect(shown).toContain('New database disks');
      expect(shown).toContain('Thursday 14 January, 22:00 to 23:00');
      const eventUrl = await browser.evaluate<string>(
        "[...document.links].find(({ innerText }) => innerText.includes('New database disks')).href",
      );
      await browser.goTo(eventUrl);
      expect(await browser.evaluate('document.body.innerText')).toContain(
        `planned work on ${component}`,
      );
    } finally {
      await browser.goTo('about:blank');
      publicServer.close();
      publicServer.closeAllConnections();
    }
  });

  it('says once what was understood of a date, and not again while other fields change', async () => {
    await visitor.open('/downtime/new');
    await browser.evaluate(listenToNews);

    const understood = await readNews({ startDate: '10 Jan 2027', startTime: '22:00', part: true });
    expect(understood.join(' ')).toContain('Sunday 10 January 2027, 22:00 to 23:00.');

    expect(await readNews({ name: 'A longer title' })).toEqual([]);
    expect((await readNews({ startDate: 'next week' })).join(' ')).not.toContain('Sunday');
  });

  it('keeps the focus on the day somebody chooses with the arrow keys', async () => {
    await visitor.open('/downtime/new');
    await visitor.submit('form[data-downtime] .form-send .button', {
      ...{ name: 'Upgrade', part: true, startDate: '10/01/2027', startTime: '22:00' },
    });
    await browser.evaluate("document.querySelector('[name=startDay]').focus()");

    await check.press('Space');
    const readAnswer = (): Promise<[string, string]> =>
      browser.evaluate("[document.activeElement.name, document.querySelector('#startDate').value]");
    expect(await readAnswer()).toEqual(['startDay', '10 January 2027']);

    await browser.send('Input.dispatchKeyEvent', {
      ...{ type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
    });
    expect(await readAnswer()).toEqual(['startDay', '1 October 2027']);
  });

  it('closes the menu of a phone when the Tab key leaves it, and gives the focus back on Escape', async () => {
    const isOpen = "document.querySelector('#menu').matches(':popover-open')";
    await visitor.open('/people');
    await browser.evaluate("document.querySelector('.admin-menu-button').focus()");
    await check.press('Enter');
    expect(await browser.evaluate(isOpen)).toBe(true);
    await check.press('Tab');
    expect(await browser.evaluate("document.activeElement.closest('#menu') !== null")).toBe(true);

    await check.press('Escape');
    expect(await browser.evaluate(isOpen)).toBe(false);
    expect(await browser.evaluate(focused)).toContain('admin-menu-button');

    await check.press('Enter');
    await browser.evaluate("document.querySelector('#menu li:last-child button').focus()");
    await check.press('Tab');
    expect(await browser.evaluate(isOpen)).toBe(false);
    expect(await browser.evaluate("document.activeElement.closest('main') !== null")).toBe(true);
  });

  it('finds a fault that is put into a page, so that no other test passes for nothing', async () => {
    await visitor.open('/people');
    await browser.evaluate(`(() => {
      const main = document.querySelector('main');
      main.insertAdjacentHTML('beforeend', '<input class="input planted"><p class="faint">faint</p><div class="wide"></div><button class="low">low</button><button class="away">away</button><button class="under">under</button><div class="cover"></div>');
      const style = new CSSStyleSheet();
      // The policy of the admin takes no style from an attribute.
      style.replaceSync('.planted { border-color: #000; } .planted:focus { outline: none; } .faint { color: #777; background: #888; } .wide { width: 2000px; height: 1px; } .low { height: 20px; } .away { position: fixed; top: -100px; } .under, .cover { position: fixed; top: 0; left: 0; width: 100px; height: 44px; } .cover { z-index: 99; background: #000; }');
      document.adoptedStyleSheets = [style];
    })()`);

    const rules = (await check.findBrokenRules()).join(' ');
    expect(rules).toContain('label: .planted');
    expect(rules).toContain('color-contrast: ');
    expect(await check.findFaintParts()).toEqual([expect.stringMatching(/^input ".*to 1$/)]);
    expect(await check.findSmallTargets()).toContainEqual(expect.stringMatching(/^button "low"/));
    expect((await check.findWideParts()).length).toBeGreaterThan(0);
    const keyboardFaults = await check.findKeyboardFaults();
    expect(keyboardFaults).toContain('input "": no ring');
    expect(keyboardFaults).toContain('button "away": outside the window');
    expect(keyboardFaults).toContain('button "under": covered by something');
  });
});
