import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ComponentStatus } from '../../packages/status/src/enums/component-status.enum.js';
import { IncidentState } from '../../packages/status/src/enums/incident-state.enum.js';
import { renderUpdateText } from '../../packages/status-server/src/services/update-text.function.js';
import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { StatusAdminStage } from './status-admin-stage.ts';

/**
 * F50, task 1751: what the admin's script adds to the incidents' screens. What the forms do without it is in
 * `packages/status-server/src/services/incident-screen.service.spec.ts`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 120_000 };

/** Texts with everything the page draws, and with what must never run. */
const messages = [
  'One\n\n**Two** and `three`.',
  '# Head\n\n- a\n- b\n\n| a | b |\n| --- | --- |\n| 1 | 2 |',
  'See https://example.com and [this](javascript:alert(1)).',
  '<img src=x onerror="document.title=1"> & <script>document.title=1</script>',
];

describe("the incidents' screens in a browser (F50, task 1751)", options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let stage: StatusAdminStage;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-admin-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    stage = await StatusAdminStage.open();
    await stage.signIn(browser, 'editor');
  });

  afterAll(async () => {
    await browser.close();
    await stage.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('shows Markdown while it is typed as the page will draw it', async () => {
    await browser.goTo(`${stage.address}/incidents/new`);
    for (const message of messages) {
      const [shown, expected] = await browser.evaluate<[string, string]>(`(() => {
        const field = document.querySelector('[name="message"]');
        field.value = ${JSON.stringify(message)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
        const drawn = document.createElement('div');
        drawn.innerHTML = ${JSON.stringify(renderUpdateText(message).toString())};
        return [document.querySelector('[data-slot="message"]').innerHTML, drawn.innerHTML];
      })()`);

      expect(shown).toBe(expected);
    }
    expect(await browser.evaluate('document.title')).toContain('Report a problem');
  });

  it('reads a typed time as the server will, so that nobody is asked about it', async () => {
    await browser.goTo(`${stage.address}/incidents/new`);
    const [readBack, shown] = await browser.evaluate<[string, string]>(`(() => {
      const form = document.querySelector('form[data-incident]');
      const type = (name, text) => {
        const field = form.querySelector('[name="' + name + '"]');
        field.value = text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      };
      form.dataset.zone = form.querySelector('[name="zone"]').value = 'Asia/Kolkata';
      type('name', 'Read once');
      type('message', 'It is over.');
      type('startDate', '28 Dec 2025');
      type('startTime', '16:12');
      return ['[data-read-back]', '[data-slot="started"]'].map(
        (selector) => document.querySelector(selector).textContent,
      );
    })()`);

    expect(readBack).toContain('Sunday 28 December 2025, 16:12. 10:42 UTC. 10:42 in London');
    expect(shown).toContain('Started 28 Dec 2025, 10:42');
    await browser.evaluate(
      `document.querySelector('form[data-incident] .form-send .button').click()`,
    );
    await browser.waitFor(`document.querySelector('h1')?.textContent === 'Read once'`);
  });

  it('sends a form with Ctrl and Enter from its text, and brings a text back that was not sent', async () => {
    const type = (values: Record<string, string>): Promise<void> =>
      browser.evaluate(`(() => {
        for (const [name, text] of Object.entries(${JSON.stringify(values)})) {
          const field = document.querySelector('form[data-incident] [name="' + name + '"]');
          field.value = text;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.focus();
        }
      })()`);
    const readMessage = (): Promise<string> =>
      browser.evaluate(`document.querySelector('[name="message"]').value`);
    await browser.goTo(`${stage.address}/incidents/new`);
    await browser.waitFor(`document.activeElement.name === 'name'`);
    expect(await browser.evaluate(`document.querySelector('.key-hint').textContent`)).toContain(
      'Enter',
    );
    await type({ name: 'Sent by key', message: 'Half a text' });

    await browser.goTo('about:blank');
    await browser.goTo(`${stage.address}/incidents/new`);

    expect(await readMessage()).toBe('Half a text');
    await type({ message: 'The whole text' });
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 };
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter });
    await browser.waitFor(`document.querySelector('h1')?.textContent === 'Sent by key'`);
    expect(await readMessage()).toBe('');
    await browser.goTo(`${stage.address}/incidents/new`);
    expect(await readMessage()).toBe('');
  });

  it('asks for no component once Resolved is chosen, and says what the button does', async () => {
    const { content } = stage.screens;
    const [component] = await content.components.list('page');
    const { target } = await content.incidents.open(stage.screens.asMember('owner'), {
      ...{ state: IncidentState.investigating, name: 'Payments fail', message: 'We are looking.' },
      components: [{ id: component?.id ?? '', status: ComponentStatus.partialOutage }],
    });
    await browser.goTo(`${stage.address}/incidents/${target.id}`);
    const readForm = (state: string): Promise<[boolean, boolean, string]> =>
      browser.evaluate(`(() => {
        document.querySelector('[name="state"][value="${state}"]').checked = true;
        const isShown = (selector) => document.querySelector(selector).checkVisibility();
        const button = document.querySelector('form[data-incident] .form-send .button');
        return [isShown('select[data-part]'), isShown('p.when-resolved'), button.innerText];
      })()`);

    expect(await readForm('monitoring')).toEqual([true, false, 'Post update']);
    expect(await readForm('resolved')).toEqual([false, true, 'Resolve incident']);
  });

  it('says that nothing is affected until a component is', async () => {
    await browser.goTo(`${stage.address}/incidents/new`);

    const shown = await browser.evaluate<boolean[]>(`['', 'major_outage', ''].map((status) => {
      document.querySelector('select[data-part]').value = status;
      return document.querySelector('.when-none').checkVisibility();
    })`);

    expect(shown).toEqual([true, false, true]);
  });

  it('gives the preview the mark of the worst component', async () => {
    await browser.goTo(`${stage.address}/incidents/new`);

    const marks = await browser.evaluate<string[]>(`(() => {
      const [first, second] = document.querySelectorAll('select[data-part]');
      return ['', 'degraded_performance', 'major_outage'].map((status) => {
        first.value = 'degraded_performance';
        second.value = status;
        second.dispatchEvent(new Event('input', { bubbles: true }));
        return document.querySelector('[data-slot="state"] .state').className;
      });
    })()`);

    expect(marks).toEqual(['state state-degraded', 'state state-degraded', 'state state-major']);
  });
});
