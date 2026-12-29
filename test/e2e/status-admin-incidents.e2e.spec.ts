import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
