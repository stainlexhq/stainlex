import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PageScriptService } from '../../packages/status/src/services/page-script.service.js';
import { createStatusPageServices } from '../../packages/status/src/status-page.module.js';
import { createGoodDayModel } from '../../packages/status/src/test-support/front-page-models.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { foreignWords, HubStage } from './f50-hub-stage.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';
import { StatusPageReader } from './status-page-reader.ts';
import { StatusPageStage } from './status-page-stage.ts';

/**
 * F50, task 1859: a hub from the paste in the admin to what a reader sees, with a real browser, a real database, the server's
 * own loop and twenty status pages over real HTTPS. Only the way to them ends on this machine.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 120_000 };

const hosts = Array.from({ length: 20 }, (_, place) => `part${String(place)}.larkmoor.example`);
const [troubledHost = '', stoppedHost = ''] = hosts;

describe('a status hub from the paste to the reader (F50, task 1859)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let hub: HubStage;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-hub-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    hub = await HubStage.open();
    await hub.admin.signIn(browser, 'editor');
  });

  afterEach(async () => {
    await browser.goTo('about:blank');
    await hub.close();
  });

  /** Pastes the twenty addresses and presses two buttons, as a person does. */
  async function pasteAll(): Promise<void> {
    await browser.goTo(`${hub.admin.address}/status-hub`);
    await browser.evaluate(
      `document.querySelector('#addresses').value = ${JSON.stringify(hosts.join('\n'))}`,
    );
    await browser.evaluate(`document.querySelector('form:has(#addresses) .button').click()`);
    await browser.waitFor("document.querySelectorAll('.found-row').length === 20");
    await browser.evaluate(`document.querySelector('form:has([name="address"]) .button').click()`);
    await browser.waitFor("document.querySelector('[role=status]')?.innerText.includes('Added.')");
  }

  it('shows twenty pages, one stopped, one in trouble, from the paste to the public files', async () => {
    await pasteAll();
    await hub.passMinutes(1);
    const { linked_pages: atFirst = [], status } = hub.readSummary();
    expect(atFirst.map(({ url }) => url)).toEqual(hosts.map((host) => `https://${host}`));
    expect(new Set(atFirst.map((page) => page.status))).toEqual(new Set(['operational']));
    expect(status).toEqual({ indicator: 'none', description: 'All systems operational' });

    hub.pages.indicators.set(troubledHost, 'major');
    hub.pages.stopped.add(stoppedHost);
    await hub.passMinutes(4);
    // A page that is silent for less than five minutes keeps its state.
    expect(hub.readSummary().linked_pages?.[1]?.status).toBe('operational');
    await hub.passMinutes(2);

    const { linked_pages: pages = [], status: now } = hub.readSummary();
    expect(pages.slice(0, 2).map((page) => page.status)).toEqual(['partial_outage', 'unknown']);
    expect(pages.slice(2).every((page) => page.status === 'operational')).toBe(true);
    expect(now.indicator).not.toBe('none');
    expect(now.description).toBe('Larkmoor part0: partial outage');
    const files = hub.readFiles();
    const front = files.get('index.html') ?? '';
    for (const place of hosts.keys()) expect(front).toContain(`Larkmoor part${String(place)}</a>`);
    expect(front).toContain('No answer since');
    for (const [key, text] of files) expect(text, key).not.toContain(foreignWords);
  });

  it('takes every green state away when the admin is stopped', async () => {
    await pasteAll();
    await hub.passMinutes(1);
    const { page } = createGoodDayModel();
    const store = new StatusPageStage(
      hub.admin.screens.access.clock.now().toISOString(),
      await new PageScriptService().createPageScript(),
      await createStatusPageServices().assets.createAssets(page),
    );
    await store.open();
    store.publishFiles(hub.listFiles());
    const reader = new StatusPageReader(browser, store);
    const readText = (): Promise<string> =>
      reader.evaluate("document.querySelector('main').innerText");
    try {
      await reader.open();
      expect((await readText()).match(/Operational/g)).toHaveLength(20);
      expect(await reader.evaluate('document.title')).toMatch(/^All systems operational/);

      store.writer = null;
      await reader.wait(620);

      const text = await readText();
      expect(text).not.toMatch(/operational/i);
      expect(text.match(/No information/g)).toHaveLength(20);
      expect(await reader.evaluate('document.title')).toMatch(/^No current information/);
    } finally {
      await reader.forgetClock();
      await store.close();
    }
  });
});
