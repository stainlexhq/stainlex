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
import { StatusPageStage } from './status-page-stage.ts';

const browserPath = findBrowser();
const options = { skip: browserPath === null && !isCi, timeout: 90_000 };

/** Ids as Instatus makes them, and one of ours, which no old address had. */
const oldIds = ['cl9x2m1q8zp0000k3j9xabcde1', 'clmabcdefghijk0123456789xyz'] as const;
const ownId = 'k3j9x2m1q8zp';

/** What `404.html` does in a real browser with the addresses that incidents had at Instatus. */
describe('an address of the page at Instatus (F50, task 1907)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let script: IPageScript;
  let assets: IPageAssets;
  let stage: StatusPageStage;

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    script = await new PageScriptService().createNotFoundScript();
    assets = await createStatusPageServices().assets.createAssets(createGoodDayModel().page);
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-old-addresses-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    stage = new StatusPageStage('2026-12-29T14:44:00.000Z', script, assets);
    await stage.open();
  });

  afterEach(async () => {
    await browser.goTo('about:blank');
    await stage.close();
  });

  /** Publishes a page at a path, with one incident for each id. */
  function publishPage(folder: string): void {
    const model = createGoodDayModel();
    const url = `https://status.larkmoor.example${folder}`;
    const html = createStatusPageServices().notFoundPage.renderNotFoundPage(
      { ...model, page: { ...model.page, url } },
      { ...assets, scriptKey: script.key },
    );
    stage.storeFile('/404.html', html.toString());
    stage.storeFile(`${folder}/${script.key}`, script.text);
    for (const id of [...oldIds, ownId])
      stage.storeFile(`${folder}/incidents/${id}`, `<h1>${id}</h1>`);
  }

  /** @returns the whole address of a path, as an old link has it. */
  const toUrl = (path: string): string => `${stage.address.slice(0, -1)}${path}`;

  it('leads /<id>, /incident/<id> and /maintenance/<id> to the incident', async () => {
    for (const folder of ['', '/status']) {
      publishPage(folder);
      for (const id of oldIds) {
        for (const path of [id, `incident/${id}`, `maintenance/${id}?utm_source=email`]) {
          // `goTo` waits for this address, which the browser leaves at once.
          await browser.send('Page.navigate', { url: toUrl(`${folder}/${path}`) });
          await browser.waitFor(`location.pathname === '${folder}/incidents/${id}'`);
          await browser.waitFor(`document.querySelector('h1').textContent === '${id}'`);
        }
      }
    }
  });

  it('stays where it is for any other address', async () => {
    publishPage('/status');
    const [id] = oldIds;
    const unasked = [
      ...[`/${id}`, `/incident/${id}`, `/status/incidents/${id}x`, `/status/history/${id}`],
      ...[`/status/${id}/`, `/status/incident/x/${id}`, `/status/${id.toUpperCase()}`],
      ...[`/status/${ownId}`, `/status/incident/${ownId}`, '/status/subscriptions'],
      ...[
        `/status/${'a'.repeat(19)}`,
        `/status/${'a'.repeat(41)}`,
        `/status//${id}`,
        '/status/a%2Fb',
      ],
    ];
    // They look like an id, and are a word or an incident that is gone.
    const asked = ['/status/scheduledmaintenances', '/status/incident/cl9x2m1q8zp0000k3j9xabcde2'];
    for (const path of [...unasked, ...asked]) {
      const before = stage.requests.length;
      await browser.goTo(toUrl(path));
      await browser.evaluate('new Promise((resolve) => setTimeout(resolve, 150))');
      expect(await browser.evaluate('location.pathname'), path).toBe(path);
      expect(await browser.evaluate("document.querySelector('h1').textContent")).toBe(
        'There is no page at this address',
      );
      const isAsked = stage.requests
        .slice(before)
        .some((request) => request.path.includes('/incidents/') && request.path !== path);
      expect(isAsked, path).toBe(asked.includes(path));
    }
  });
});
