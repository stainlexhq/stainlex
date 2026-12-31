import { readFile } from 'node:fs/promises';

import { ComponentStatus, createStatusModule } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { buildTrialRequest } from '../browser/api-trial-request.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { ITrialCall } from '../interfaces/i-trial-call.js';
import { adminOrigin } from '../test-support/admin-access.spec-support.js';
import { ApiCalls } from '../test-support/api-calls.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import { buildApiDocument } from './api-document.function.js';
import { listReferenceCalls } from './api-reference.function.js';

/** The policy of every page of the admin, written out, so that a change of it fails here. */
const usualPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; form-action 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'";

/** The one of the page readers see. */
const publicPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

const roles = ['viewer', 'editor', 'owner'];
const calls = listReferenceCalls(buildApiDocument());

let api: ApiCalls;
beforeEach(async () => {
  api = await ApiCalls.open();
});
afterEach(async () => {
  await api.close();
});

/** @returns the reading calls that "Try it" offers, as the script finds them. */
function readTrialCalls(html: string): Array<ITrialCall & { id: string }> {
  const options = html.matchAll(
    /<option value="(\w+)" data-path="([^"]*)" data-parameters="([^"]*)"/g,
  );
  return [...options].map(([, id = '', path = '', names = '']) => ({
    ...{ id, path, parameters: names.split(' ').filter((name) => name !== '') },
  }));
}

describe('the screen "API" (F50, task 1783)', () => {
  it('opens for every role, and for no key', async () => {
    for (const path of ['/api', '/api?call=listComponents', '/api/openapi.json']) {
      for (const role of roles) {
        expect((await api.screens.request(path, role)).status, `${path} ${role}`).toBe(200);
      }
      const adminKey = await api.makeKey({ id: `admin ${path}`, scope: 'admin' });
      const headers = { Authorization: `Bearer ${adminKey}` };
      expect((await api.send(path, { headers })).status, path).toBe(401);
      expect((await api.send(path, {})).status, path).toBe(401);
      expect((await api.send(path, { method: 'POST' })).status, path).toBe(405);
    }
    const cookie = await api.screens.access.signIn('owner');
    const withSession = { Cookie: cookie, Authorization: null };
    expect((await api.call({ path: '/components', headers: withSession })).status).toBe(401);
  });

  it('shows the address without the slashes at the end of `adminUrl`, however many', async () => {
    const { access } = api.screens;
    const headers = { Cookie: await access.signIn('owner') };
    for (const slashes of ['', '/', '///']) {
      const handler = await access.buildAdminHandler({ adminUrl: `${adminOrigin}${slashes}` });
      const answer = await handler.handle(new Request(`${adminOrigin}/api`, { headers }), '::1');
      expect(await answer.text()).toContain(`<dd class="api-code">${adminOrigin}</dd>`);
    }
    const startedAt = readThreadTimeMs();
    await access.buildAdminHandler({ adminUrl: `${adminOrigin}${'/'.repeat(100_000)}x` });
    expect(readThreadTimeMs() - startedAt).toBeLessThan(1500);
  });

  it('allows calls to our own host on this page alone', async () => {
    const readPolicy = async (path: string): Promise<string | null> =>
      (await api.screens.request(path, 'owner')).headers.get('Content-Security-Policy');
    const { routes } = api.handler;
    const paths = routes
      .filter(({ method, path }) => method === 'GET' && !path.startsWith('/settings/preview'))
      .map(({ path }) => path.replace(/<\w+>/g, 'x'));
    expect(paths).toContain('/api');
    expect(paths).toContain('/sign-in');
    for (const path of paths.filter((one) => one !== '/api')) {
      expect(await readPolicy(path), path).toBe(usualPolicy);
    }
    expect(await readPolicy('/api')).toBe(`${usualPolicy}; connect-src 'self'`);
    expect(await readPolicy('/api?call=nothing')).toBe(usualPolicy);
    expect((await api.send('/api', {})).headers.get('Content-Security-Policy')).toBe(usualPolicy);
  });

  it('tells the address and the id of this page, and who gives me a key', async () => {
    for (const role of roles) {
      const html = await api.screens.openScreen('/api', role);
      expect(html).toContain(`<dd class="api-code">${adminOrigin}</dd>`);
      expect(html).toContain('<dd class="api-code">page</dd>');
      expect(html.includes('href="/people?add=key#keyName"')).toBe(role === 'owner');
      expect(html.includes('Ask an owner of this page')).toBe(role !== 'owner');
      expect(html).toContain('<a href="/api" aria-current="page">');
      expect(html).toContain('60 calls a minute');
    }
  });

  it('shows every call at an address of its own, with a command to copy', async () => {
    const overview = await api.screens.openScreen('/api', 'viewer');
    for (const { method, path, operation } of calls) {
      const address = `/api?call=${operation.operationId}`;
      expect(overview).toContain(`href="${address}"`);
      const html = await api.screens.openScreen(address, 'viewer');
      expect(html).toContain(`<h1>${operation.summary}</h1>`);
      const words = readWords(html);
      expect(words).toContain(`${method} ${path}`);
      expect(words).toContain(`'${adminOrigin}/v1/pages/page/`);
      expect(words).toContain('Authorization: Bearer YOUR_KEY');
      const isSentFromHere = html.includes('data-api-trial');
      expect(isSentFromHere, operation.operationId).toBe(method === 'GET');
      expect(words.includes('is not sent from here')).toBe(
        operation['x-key-scope'] !== RouteScope.read && !isSentFromHere,
      );
    }
    expect((await api.screens.request('/api?call=nothing', 'viewer')).status).toBe(404);
  });

  it('finds a call by a field of it, without a script', async () => {
    const found = await api.screens.openScreen('/api?q=Impact_Override', 'viewer');
    expect(found).toContain('href="/api?call=createIncident"');
    expect(found).not.toContain('href="/api?call=listComponents"');
    const none = await api.screens.openScreen('/api?q=%3Cimg+src%3Dx%3E', 'viewer');
    expect(none).not.toContain('<img src=x>');
    expect(readWords(none)).toContain('No call has "&lt;img src=x&gt;" in it.');
  });

  it('gives the document to download', async () => {
    const answer = await api.screens.request('/api/openapi.json', 'viewer');
    expect(answer.headers.get('Content-Disposition')).toBe('attachment; filename="openapi.json"');
    expect(answer.headers.get('Cache-Control')).toBe('no-store');
    expect(await answer.json()).toEqual(JSON.parse(JSON.stringify(buildApiDocument())));
  });

  it('sends nothing but reading calls from the document, without the session', async () => {
    const html = await api.screens.openScreen('/api?call=getComponent', 'viewer');
    const trials = readTrialCalls(html);
    const reading = calls.filter(({ method }) => method === 'GET');
    expect(trials.map(({ id }) => id)).toEqual(
      reading.map(({ operation }) => operation.operationId),
    );
    const { id } = await api.screens.find('Refunds');
    const group = await api.screens.findGroupId('Payments');
    await api.screens.openIncident('Down', 'Webhooks', ComponentStatus.majorOutage);
    const incidents = await api.call<Array<{ id: string }>>({ path: '/incidents' });
    const vendor = { linked_page: { url: 'vendor.example.com', name: 'Vendor', is_read: false } };
    const linkedPage = await api.call({ method: 'POST', path: '/linked-pages', body: vendor });
    const values = new Map([
      ...([
        ['component_id', id],
        ['group_id', group],
        ['linked_page_id', String(linkedPage.body.id)],
        ['per_page', '2'],
      ] as const),
      ...([
        ['incident_id', incidents.body[0]?.id ?? ''],
        ['q', 'a&b=c#d'],
        ['subscriber_id', 'somebody'],
      ] as const),
    ]);
    const forOwners = new Set(
      reading
        .filter(({ operation }) => operation['x-key-scope'] === RouteScope.admin)
        .map(({ operation }) => operation.operationId),
    );
    await api.screens.access.server.store.outsideWrites.write([
      {
        sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
          VALUES ('somebody', 'page', 'email', 'ada@example.com', 'hash', 'active', 1, 'token', 1, '{}')`,
        values: [],
      },
    ]);
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const adminKey = await api.makeKey({ id: 'admin', scope: 'admin' });
    for (const trial of trials) {
      const built = buildTrialRequest(trial, values, readKey);
      if (typeof built === 'string') throw new Error(built);
      expect(built.request).toEqual({
        ...{ method: 'GET', headers: { Authorization: `Bearer ${readKey}` } },
        ...{ credentials: 'omit', cache: 'no-store', redirect: 'error' },
        referrerPolicy: 'no-referrer',
      });
      expect(built.address).toMatch(/^\/v1\/pages\/page\/[\w/-]+(?:\?[\w=&%]+)?$/);
      expect(built.address).not.toContain(readKey);
      const isForOwners = forOwners.has(trial.id);
      const status = isForOwners ? 403 : 200;
      expect((await api.send(built.address, built.request)).status, trial.id).toBe(status);
      const headers = { Authorization: `Bearer ${adminKey}` };
      expect((await api.send(built.address, { headers })).status, trial.id).toBe(200);
    }
  });

  it('sends no call with a part that leads to another address, or with something that is no key', () => {
    const trial = {
      path: '/v1/pages/page/components/{component_id}',
      parameters: ['component_id'],
    };
    for (const id of [
      '',
      '.',
      '..',
      '../../people',
      'a/b',
      'a?b',
      'a#b',
      '%2e%2e',
      '//evil.example',
    ]) {
      expect(buildTrialRequest(trial, new Map([['component_id', id]]), 'key'), id).toMatch(
        /component_id/,
      );
    }
    for (const key of ['', 'two words', 'a\nX-Other: b', 'schlüssel']) {
      expect(buildTrialRequest(trial, new Map([['component_id', 'a']]), key), key).toMatch(/key/);
    }
  });

  it('keeps the key in the field', async () => {
    const html = await api.screens.openScreen('/api?call=listComponents', 'viewer');
    const [, panel = ''] = /data-api-trial>(.*?)<\/section>/s.exec(html) ?? [];
    expect(panel).toMatch(/<input class="input key-input" type="text"[^>]* autocomplete="off"/);
    // Without a name and outside a form, a browser neither sends a field nor offers to keep it.
    expect(panel).not.toMatch(/<form|\sname=/);
    const before = html.slice(0, html.indexOf('data-api-trial'));
    expect(before.lastIndexOf('</form>')).toBeGreaterThan(before.lastIndexOf('<form'));
    const files = ['api-trial.ts', 'api-trial-request.ts'];
    const source = (
      await Promise.all(
        files.map((file) => readFile(new URL(`../browser/${file}`, import.meta.url), 'utf8')),
      )
    ).join('');
    expect(source).toMatch(/'pagehide'/);
    for (const forbidden of [
      ...['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'console.'],
      ...['history.', 'location', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write'],
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
  });

  it('loads nothing from another host', async () => {
    for (const path of ['/api', '/api?call=createIncident', '/api?call=listIncidents']) {
      const html = await api.screens.openScreen(path, 'owner');
      const loaded = [...html.matchAll(/<(?:script|link|img|iframe)[^>]* (?:src|href)="([^"]*)"/g)];
      expect(loaded.length).toBeGreaterThan(1);
      for (const [, address] of loaded) {
        expect(address).toMatch(/^\/(?!\/)/);
      }
      expect(html).not.toMatch(/swagger|redoc/i);
    }
  });

  it('is named nowhere on the public page', async () => {
    const { access } = api.screens;
    await api.screens.openIncident('Down', 'Webhooks', ComponentStatus.majorOutage);
    await createStatusModule(access.parts)
      .createPublishPass({
        isEmergencyFile: null,
        ...{ store: access.server.store, target: access.publishTarget },
        settings: { pageId: 'page', publicUrl: 'https://status.example.com', generator: '1' },
      })
      .publish();
    const files = [...access.publishTarget.files].map(([key, { bytes }]) => {
      return [key, new TextDecoder().decode(bytes)] as const;
    });
    const frontPage = files.find(([key]) => key === 'index.html')?.[1] ?? '';
    const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(frontPage)?.[1];
    expect(policy?.replaceAll('&#39;', "'")).toBe(publicPolicy);
    expect(files.length).toBeGreaterThan(5);
    for (const [key, text] of files) {
      for (const word of ['admin.example.com', 'openapi.json', '"/api"', '/api?', '/v1/pages']) {
        expect(text.includes(word) || key.includes(word), `${key} names ${word}`).toBe(false);
      }
    }
  });
});
