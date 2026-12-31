import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { standInKey } from '../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { ImportStage } from './f50-import-stage.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';

/**
 * F50, task 1808: the move from Statuspage as a person makes it, with the built command line, a browser and a stand-in for
 * Statuspage. It asks once a second, as the real one wants, so each reading takes most of a minute.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 400_000 };

const readingLimits = { timeout: 180_000, interval: 1_000 };

describe('the import from Statuspage in a browser (F50, task 1808)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let stage: ImportStage;

  /** Waits until the open screen says something, without loading it again. */
  async function waitForWords(words: string): Promise<void> {
    await vi.waitFor(
      async () => expect(await browser.evaluate('document.body.innerText')).toContain(words),
      readingLimits,
    );
  }

  /** @returns the public page as a web server over the folder gives it. */
  function readPublicPage(): Promise<string> {
    return readFile(join(stage.place.folder, 'page', 'index.html'), 'utf8').catch(() => '');
  }

  beforeAll(async () => {
    if (browserPath === null) throw new Error('no Chrome or Edge on this machine');
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-import-browser-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    stage = await ImportStage.open();
    await stage.signIn(browser);
  }, 180_000);

  afterAll(async () => {
    await browser.close();
    await stage.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('imports, keeps an edit made here, and imports again', async () => {
    // From the first screen of a new page, with one link, one key and two buttons.
    await browser.evaluate(`document.querySelector('a[href="/import?from=statuspage"]').click()`);
    await waitForWords('API key of Statuspage');
    await stage.giveKey(browser);
    await waitForWords('You can close this window.');
    // The window is closed, and the server goes on.
    await browser.goTo('about:blank').catch(() => undefined);
    await browser.goTo(`${stage.address}/import`);
    await waitForWords('What comes over');
    expect(await readPublicPage()).toBe('');

    await browser.evaluate("document.querySelector('.form-send button').click()");
    await waitForWords('Larkmoor is imported');
    await vi.waitFor(async () => expect(await readPublicPage()).toContain('Larkmoor'), 60_000);
    // The recorded page has open incidents, so ours was never seen without them.
    expect(await readPublicPage()).not.toContain('All systems operational');
    // The mark of Statuspage is for the import, never for readers.
    expect(await readPublicPage()).not.toMatch(/statuspage-name|#FFC716/u);

    await browser.goTo(`${stage.address}/components`);
    await browser.evaluate(`document.querySelector('a.row-title[href^="/components/"]').click()`);
    await browser.waitFor(`document.querySelector('[name="name"]')`);
    await browser.evaluate(`(() => {
      const field = document.querySelector('[name="name"]');
      field.value = 'Named here';
      field.form.querySelector('.form-send button').click();
    })()`);
    await vi.waitFor(async () => expect(await readPublicPage()).toContain('Named here'), 60_000);

    await browser.goTo(`${stage.address}/import`);
    await browser.evaluate(`document.querySelector('a[href="/import?again=yes"]').click()`);
    await waitForWords('API key of Statuspage');
    await stage.giveKey(browser);
    await waitForWords('What comes over');
    await browser.evaluate("document.querySelector('.form-send button').click()");
    await waitForWords('What to look at');
    expect(await browser.evaluate('document.body.innerText')).toContain('Somebody changed it here');
    expect(await readPublicPage()).toContain('Named here');

    // The key was given twice, and is nowhere.
    const database = await readFile(join(stage.place.folder, 'status.sqlite'), 'latin1');
    const log = await readFile(join(stage.place.folder, 'status.sqlite-wal'), 'latin1').catch(
      () => '',
    );
    expect(database + log + stage.log).not.toContain(standInKey);
  });
});
