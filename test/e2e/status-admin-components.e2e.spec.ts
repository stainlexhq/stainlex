import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { StatusAdminStage } from './status-admin-stage.ts';

/**
 * F50, task 1750: the components' screens in a real browser: on a phone without a script, by keyboard alone, and what the
 * script adds. What the forms do is in `packages/status-server/src/services/component-screens.spec.ts`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 120_000 };

/** Everything that can be pressed by itself and is lower than a thumb needs; a link inside a sentence may be. */
const tooLowTargets = `[...document.querySelectorAll('main :is(a, button, select, summary, input:not([type=hidden]))')]
  .filter((element) => element.checkVisibility() && element.closest('p') === null)
  .map((element) => element.closest('label') ?? element)
  .filter((element) => element.getBoundingClientRect().height < 44)
  .map((element) => element.outerHTML.slice(0, 120))`;

/** How a key is sent. */
const keys = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
} as const;

describe("the components' screens in a browser (F50, task 1750)", options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let stage: StatusAdminStage;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-admin-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    stage = await StatusAdminStage.open();
    await stage.signIn(browser, 'editor');
  });

  afterEach(async () => {
    await browser.send('Emulation.setScriptExecutionDisabled', { value: false });
    await browser.send('Emulation.clearDeviceMetricsOverride', {});
    await browser.goTo('about:blank');
    await stage.close();
  });

  /** Opens a screen of the admin. */
  async function openScreen(path: string): Promise<void> {
    await browser.goTo('about:blank');
    await browser.goTo(`${stage.address}${path}`);
  }

  /** Presses a key and lets it go. */
  async function press(name: keyof typeof keys): Promise<void> {
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', ...keys[name] });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', ...keys[name] });
  }

  /** @returns a point near the left end of a row, at a part of its height, where no button is. */
  async function readPoint(id: string, part: number): Promise<[number, number]> {
    return browser.evaluate<[number, number]>(`(() => {
      const box = document.querySelector('[data-row="${id}"]').getBoundingClientRect();
      return [box.left + 300, box.top + box.height * ${String(part)}];
    })()`);
  }

  /** Goes on with the Tab key until a selector finds the element with the focus. */
  async function tabTo(selector: string): Promise<void> {
    for (let count = 0; count < 60; count += 1) {
      await press('Tab');
      if (
        await browser.evaluate<boolean>(
          `document.activeElement.matches(${JSON.stringify(selector)})`,
        )
      ) {
        return;
      }
    }
    throw new Error(`the Tab key never reaches ${selector}`);
  }

  it('filters a long list by name, and leaves no empty group behind', async () => {
    for (let index = 0; index < 12; index += 1) {
      const name = `Region ${String(index)}`;
      await stage.screens.content.components.create(stage.screens.asMember('owner'), { name });
    }
    await openScreen('/components');
    const readShown = (text: string): Promise<string[]> =>
      browser.evaluate(`(() => {
        const field = document.querySelector('#componentFilter');
        field.value = ${JSON.stringify(text)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
        return [...document.querySelectorAll('[data-row] .row-title, .panel-title')]
          .filter((element) => element.checkVisibility())
          .map((element) => element.textContent);
      })()`);

    const found = await readShown('region 11');

    expect(found).toContain('Region 11');
    expect(found).not.toContain('Payments');
    expect(found).not.toContain('Region 1');
    expect(await readShown('')).toContain('Payments');
  });

  it('works at 390 pixels', async () => {
    const { id } = await stage.screens.find('Refunds');
    const groupId = await stage.screens.findGroupId('Payments');
    await browser.send('Emulation.setScriptExecutionDisabled', { value: true });
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    const paths = [
      '/components',
      '/components?view=order',
      `/components/${id}`,
      `/components/groups/${groupId}`,
    ];

    for (const path of paths) {
      await openScreen(path);
      expect(await browser.evaluate<number>('document.documentElement.scrollWidth')).toBe(390);
      expect(await browser.evaluate<string[]>(tooLowTargets)).toEqual([]);
    }

    await openScreen('/components');
    await browser.evaluate(`document.querySelector('#status-${id}').value = 'major_outage'`);
    await browser.evaluate(`document.querySelector('button[value="${id}"]').click()`);
    await browser.waitFor("document.querySelector('.message[role=status]')");
    expect((await stage.screens.find('Refunds')).shownStatus).toBe('major_outage');
  });

  it('sets a status and moves a component by keyboard alone', async () => {
    const { id } = await stage.screens.find('Refunds');
    await openScreen('/components');

    await tabTo(`#status-${id}`);
    await press('Space');
    await press('ArrowDown');
    await press('Enter');
    await tabTo(`button[value="${id}"]`);
    await press('Enter');
    await browser.waitFor("document.querySelector('.message[role=status]')");
    expect((await stage.screens.find('Refunds')).shownStatus).toBe('under_maintenance');

    await openScreen('/components?view=order');
    await tabTo(`button[value="up:${id}"]`);
    await press('Enter');
    await browser.waitFor(`location.search.includes('moved=${id}') && document.hasFocus()`);
    // The focus is on the same button again, so the next press needs no Tab.
    await browser.waitFor(`document.activeElement.value === 'up:${id}'`);
    await press('Enter');
    await browser.waitFor(`document.activeElement.value === 'down:${id}'`);
    expect((await stage.screens.listNames())[0]).toBe('Refunds');
  });

  it('shows with the script what a press will do, and lets a mouse drag a line', async () => {
    const { id } = await stage.screens.find('Refunds');
    await openScreen('/components');
    const row = `document.querySelector('button[value="${id}"]').className`;
    const choose = (status: string): Promise<unknown> =>
      browser.evaluate(`(() => {
        const list = document.querySelector('#status-${id}');
        list.value = '${status}';
        list.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    await choose('major_outage');
    expect(await browser.evaluate(row)).toBe('button');
    await choose('operational');
    expect(await browser.evaluate(row)).toContain('button-quiet');

    await openScreen(`/components/${id}`);
    await browser.evaluate(`(() => {
      const name = document.querySelector('#name');
      name.value = '<b>Credits</b>';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.confirm').open = true;
      document.querySelector('[data-keep]').click();
    })()`);
    expect(await browser.evaluate("document.querySelector('.preview-title').textContent")).toBe(
      '<b>Credits</b>',
    );
    expect(await browser.evaluate("document.querySelector('.confirm').open")).toBe(false);
    expect(await browser.evaluate("document.querySelector('#name').value")).toBe('<b>Credits</b>');

    const desktop = { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false };
    await browser.send('Emulation.setDeviceMetricsOverride', desktop);
    await openScreen('/components?view=order');
    const first = await stage.screens.find('Payments API');
    const [startX, startY] = await readPoint(id, 0.5);
    const [endX, endY] = await readPoint(first.id, 0.2);
    const mouse = { button: 'left', buttons: 1, clickCount: 1 };
    const at = { x: startX, y: startY };
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse, ...at });
    for (const step of [0.1, 0.5, 0.9, 1]) {
      const x = startX + (endX - startX) * step;
      const y = startY + (endY - startY) * step;
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...mouse, x, y });
    }
    const end = { x: endX, y: endY };
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse, ...end });
    await browser.waitFor("location.search.includes('by=place')");
    expect((await stage.screens.listNames()).slice(0, 3)).toEqual([
      'Refunds',
      'Payments API',
      'Checkout page',
    ]);
  });
});
