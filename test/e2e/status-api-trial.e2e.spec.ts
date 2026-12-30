import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ComponentStatus } from '@stainlex/status';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IRunningHttpServer } from '../../packages/status-runners/src/interfaces/i-running-http-server.js';
import { NodeHttpServerService } from '../../packages/status-runners/src/services/node-http-server.service.js';
import { ApiCalls } from '../../packages/status-server/src/test-support/api-calls.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';

/**
 * F50, task 1783 (D264): "Try it" on the admin's page "API" in a real browser, under the page's own Content-Security-Policy and
 * with the real API behind it. What is sent is what the server gets, and what is kept is what the browser has.
 */

const browserPath = findBrowser();
const isSkipped = browserPath === null && !isCi;
const options = { skip: isSkipped, timeout: 90_000 };

const hostileName = '<img src=x onerror="document.title=1">';
const answer = "document.querySelector('[data-trial-answer]')";
const status = "document.querySelector('[data-trial-status]').textContent";

describe('trying a call of the API in the admin (F50, task 1783)', options, () => {
  let api: ApiCalls;
  let server: IRunningHttpServer;
  let browser: HeadlessBrowser;
  let profilePath: string;
  let address: string;
  const requests: Request[] = [];

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    api = await ApiCalls.open();
    const { access, content } = api.screens;
    await content.components.create(api.screens.asMember('owner'), { name: hostileName });
    await api.screens.openIncident('Down', 'Refunds', ComponentStatus.majorOutage);
    const handler = await access.buildAdminHandler();
    server = await new NodeHttpServerService({
      handle: (request, client): Promise<Response> => {
        requests.push(request.clone());
        return handler.handle(request, client);
      },
    }).listen(0, '127.0.0.1');
    address = `http://localhost:${String(server.port)}`;
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-api-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    const [name = '', value = ''] = (await access.signIn('viewer')).split('=');
    await browser.send('Network.setCookie', {
      ...{ name, value, url: address, path: '/', secure: true, httpOnly: true },
    });
  });

  afterAll(async () => {
    await browser.close();
    await server.close();
    await api.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  /** Opens the call, on a page that nobody has used yet. */
  async function openTrial(): Promise<void> {
    // `goTo` tells pages apart by their path alone.
    await browser.goTo(`${address}/log`);
    await browser.goTo(`${address}/api?call=listComponents`);
    requests.length = 0;
  }

  /** Pastes a key and sends the call that is chosen. */
  async function send(key: string): Promise<void> {
    await browser.evaluate(
      `document.querySelector('.key-input').value = ${JSON.stringify(key)};
       document.querySelector('[data-trial-send]').click()`,
    );
    await browser.waitFor(`!${answer}.hidden`);
  }

  it('sends a call with the key and without the session, and shows the answer as text', async () => {
    await openTrial();
    await send(api.key);

    // The browser may still fetch a file of the screen itself, such as its icon.
    const calls = requests.filter(({ url }) => new URL(url).pathname.startsWith('/v1/'));
    const [request] = calls;
    expect(calls).toHaveLength(1);
    expect(request?.method).toBe('GET');
    expect(new URL(request?.url ?? '').pathname).toBe('/v1/pages/page/components');
    expect(request?.headers.get('Authorization')).toBe(`Bearer ${api.key}`);
    expect(request?.headers.get('Cookie')).toBeNull();
    expect(await browser.evaluate(status)).toMatch(/^200 OK, \d+ ms$/);
    expect(await browser.evaluate(`${answer}.textContent`)).toContain(JSON.stringify(hostileName));
    expect(await browser.evaluate(`${answer}.querySelector('img')`)).toBeNull();
    expect(await browser.evaluate('document.title')).not.toBe('1');
  });

  it('shows what the key may see and no more', async () => {
    await openTrial();
    await send('not-a-key-of-this-page');

    expect(await browser.evaluate(status)).toMatch(/^401 /);
    expect(await browser.evaluate(`${answer}.textContent`)).toContain('Could not authenticate');
  });

  it('keeps the key nowhere, and forgets it when the page is left', async () => {
    await openTrial();
    await send(api.key);
    const kept = await browser.evaluate<string>(
      `JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state])`,
    );
    expect(kept).not.toContain(api.key);

    await browser.goTo(`${address}/log`);
    await browser.evaluate('history.back()');
    await browser.waitFor("location.pathname === '/api' && document.querySelector('.key-input')");
    expect(await browser.evaluate("document.querySelector('.key-input').value")).toBe('');
    expect(await browser.evaluate(`${answer}.textContent`)).toBe('');
    const addresses = requests.map(
      ({ url, headers }) => `${url} ${String(headers.get('Referer'))}`,
    );
    expect(addresses.join('\n')).not.toContain(api.key);
  });

  it('can reach no other host', async () => {
    await openTrial();
    const outcome = await browser.evaluate<string>(
      `new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective));
        fetch('http://127.0.0.1:${String(server.port)}/healthz').catch(() => undefined);
      })`,
    );
    expect(outcome).toBe('connect-src');
  });
});
