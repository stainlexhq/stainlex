import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resolvePublishHeaders } from '../../packages/status/src/services/publish-headers.function.js';
import { createStatusModule } from '../../packages/status/src/status.module.js';
import { ComponentScreens } from '../../packages/status-server/src/test-support/component-screens.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';

/**
 * F50, tasks 1781 and 1782: a team's own CSS, header and footer on the published page, in a real browser. What is refused
 * when it is saved is in `packages/status/src/services/custom-html.service.spec.ts`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 120_000 };

const mockups = new URL(
  '../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/',
  import.meta.url,
);
const otherBrand = readFileSync(new URL('overrides.css', mockups), 'utf8');
const otherPage = readFileSync(new URL('overrides.html', mockups), 'utf8');
const [otherHeader = ''] = /<header class="haverstock-header">.*?<\/header>/s.exec(otherPage) ?? [];
const [otherFooter = ''] = /<footer class="haverstock-footer">.*?<\/footer>/s.exec(otherPage) ?? [];

/** Every way to run a script or to reach another host that the check refuses. Each script says that it ran. */
const refusedHtml = `<div id="hostile">
<script>window.ran = 'script'</script>
<script src="https://evil.example/a.js"></script>
<script src="data:text/javascript,window.ran='data'"></script>
<img src="/nothing.png" onerror="window.ran = 'onerror'">
<svg onload="window.ran = 'svg'"><script>window.ran = 'svg script'</script></svg>
<details open ontoggle="window.ran = 'toggle'"><summary>x</summary></details>
<a id="address" href="javascript:void (window.ran = 'address')">x</a>
<button id="press" onclick="window.ran = 'press'">x</button>
<iframe srcdoc="<script>parent.ran = 'srcdoc'</script>"></iframe>
<iframe src="javascript:parent.ran = 'frame'"></iframe>
<iframe src="/index.html"></iframe>
<object data="/index.html"></object>
<form id="form" action="/sent"><input name="password"></form>
<img src="https://evil.example/a.png"><p id="styled" style="position: fixed">x</p>
<base href="https://evil.example/">
<div><!-- never closed`;

/** What a screen reader and a keyboard need of a page, as sentences about what is missing. */
const findAccessFaults = `(() => {
  const faults = [];
  const count = (selector) => document.querySelectorAll(selector).length;
  if (count('h1') !== 1) faults.push('not one h1');
  if (count('main') !== 1) faults.push('not one main');
  if (document.documentElement.lang === '') faults.push('no language');
  const first = document.querySelector('a, button, input, summary');
  if (first.className !== 'skip-link' || document.querySelector(first.hash)?.localName !== 'main') faults.push('no way past the header');
  const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id);
  if (new Set(ids).size !== ids.length) faults.push('an id comes twice');
  for (const element of document.querySelectorAll('nav')) {
    if (!element.ariaLabel) faults.push('a nav without a name');
  }
  for (const element of document.querySelectorAll('a, button')) {
    if ((element.ariaLabel ?? element.textContent).trim() === '') faults.push('a link without words: ' + element.outerHTML);
  }
  const luminance = (colour) => {
    const [red, green, blue] = colour.match(/[\\d.]+/g).slice(0, 3).map((part) => part / 255)
      .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const readGround = (element) => {
    const ground = getComputedStyle(element).backgroundColor;
    return ground !== 'rgba(0, 0, 0, 0)' || element.parentElement === null ? ground : readGround(element.parentElement);
  };
  for (const element of document.querySelectorAll('body > header :is(a, p), body > footer :is(a, p)')) {
    const [light, dark] = [getComputedStyle(element).color, readGround(element)].map(luminance).sort((a, b) => b - a);
    if ((light + 0.05) / (dark + 0.05) < 4.5) faults.push('hard to read: ' + element.textContent);
    if (parseFloat(getComputedStyle(element).fontSize) < 12) faults.push('too small: ' + element.textContent);
  }
  return faults;
})()`;

describe("the team's own header and footer in a browser (F50, task 1782)", options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let screens: ComponentScreens;
  let server: Server;
  let requested: string[];

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-html-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    await browser.send('Page.enable', {});
  });

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  beforeEach(async () => {
    screens = await ComponentScreens.open();
    requested = [];
    server = createServer((request, response) => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      requested.push(path);
      const key = path === '/' ? 'index.html' : path.slice(1);
      void screens.access.publishTarget.readBytes(key).then((bytes) => {
        const { contentType } = resolvePublishHeaders(key);
        response.writeHead(bytes === null ? 404 : 200, { 'Content-Type': contentType });
        response.end(bytes ?? '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(async () => {
    await browser.send('Emulation.clearDeviceMetricsOverride', {});
    await browser.goTo('about:blank');
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await screens.close();
  });

  /** Publishes the page as it is in the database, and opens it. */
  async function openPublished(): Promise<void> {
    const { parts, publishTarget: target, server: adminServer } = screens.access;
    const { port } = server.address() as AddressInfo;
    const publicUrl = `http://127.0.0.1:${String(port)}`;
    await createStatusModule(parts)
      .createPublishPass({
        ...{ store: adminServer.store, target, isEmergencyFile: null },
        settings: { pageId: 'page', publicUrl, generator: '1' },
      })
      .publish();
    await browser.goTo(`${publicUrl}/`);
  }

  it('runs no script even when a refused text is written to the database', async () => {
    await screens.access.server.database.writeBatch([
      {
        sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.customHeaderHtml', ?1, '$.customFooterHtml', ?1)",
        values: [refusedHtml],
      },
    ]);
    const { identifier } = await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        "window.stopped = []; addEventListener('securitypolicyviolation', (event) => stopped.push(event.effectiveDirective));",
    });
    await openPublished();
    await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

    // It got as far as the page: only the policy is left to stop it.
    expect(await browser.evaluate("document.querySelectorAll('#hostile script').length")).toBe(8);
    expect(await browser.evaluate('window.ran ?? null')).toBeNull();
    await browser.evaluate(
      "document.querySelector('#address').click(); document.querySelector('#press').click(); document.querySelector('#form').requestSubmit()",
    );
    await browser.evaluate('new Promise((resolve) => setTimeout(resolve, 500))');

    expect(await browser.evaluate('window.ran ?? null')).toBeNull();
    const stopped = await browser.evaluate<string[]>('[...new Set(stopped)].sort()');
    expect(stopped).toEqual(
      expect.arrayContaining([
        ...['base-uri', 'form-action', 'frame-src', 'img-src', 'object-src'],
        ...['script-src-attr', 'script-src-elem', 'style-src-attr'],
      ]),
    );
    expect(requested).not.toContain('/sent');
    expect(
      await browser.evaluate("getComputedStyle(document.querySelector('#styled')).position"),
    ).toBe('static');
    // The news stands outside the tags that were never closed.
    expect(await browser.evaluate("document.querySelector('main').parentElement.localName")).toBe(
      'body',
    );
    expect(await browser.evaluate("document.querySelector('h1').offsetHeight > 0")).toBe(true);
  });

  it('passes the accessibility checks with the other brand of the mockups, on a phone and a wide screen', async () => {
    await screens.content.pageSettings.change(screens.asMember('owner'), {
      ...{ customCss: otherBrand, customHeaderHtml: otherHeader, customFooterHtml: otherFooter },
    });
    for (const width of [390, 1440]) {
      await browser.send('Emulation.setDeviceMetricsOverride', {
        ...{ width, height: 900, deviceScaleFactor: 1, mobile: width === 390 },
      });
      await openPublished();

      expect(await browser.evaluate(findAccessFaults)).toEqual([]);
      expect(await browser.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(
        width,
      );
      expect(
        await browser.evaluate(
          "[getComputedStyle(document.querySelector('.haverstock-header')).backgroundColor, getComputedStyle(document.body).fontFamily.split(',')[0]]",
        ),
      ).toEqual(['rgb(22, 25, 59)', 'Charter']);
    }
  });
});
