import { type ISiteModel, resolvePublishHeaders } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiPreview } from '../interfaces/i-api-preview.js';
import { ApiCalls } from '../test-support/api-calls.spec-support.js';

let api: ApiCalls;

beforeEach(async () => {
  api = await ApiCalls.open();
});

afterEach(async () => {
  await api.close();
});

/** Everything a pass or a change would write. */
async function readState(): Promise<unknown> {
  const { publishTarget, server } = api.screens.access;
  const rows = await server.store.reader.readAll({
    sql: 'SELECT (SELECT revision FROM page) AS revision, (SELECT count(*) FROM publication) AS notes, (SELECT count(*) FROM lease) AS leases, (SELECT count(*) FROM change) AS changes',
    values: [],
  });
  return [rows, await publishTarget.list('')];
}

describe('GET P/preview (F50, task 1762)', () => {
  it('gives every file a pass would publish, and publishes nothing', async () => {
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const headers = { Authorization: `OAuth ${readKey}` };
    const before = await readState();
    const { status, body } = await api.call<IApiPreview>({ path: '/preview', headers });

    expect(status).toBe(200);
    expect(await readState()).toEqual(before);
    expect(body).toMatchObject({ page_id: 'page', generator: '0.0.0-test', missing_keys: [] });
    const keys = body.files.map(({ key }) => key);
    expect(keys).toEqual([...keys].sort());
    expect(keys).toEqual(
      expect.arrayContaining(['index.html', '404.html', 'live.json', 'publish.json', 'uptime']),
    );
    expect(keys.some((key) => key.startsWith('passes/'))).toBe(false);
    for (const { key, content_type } of body.files) {
      expect(content_type).toBe(resolvePublishHeaders(key).contentType);
    }
    const front = body.files.find(({ key }) => key === 'index.html');
    expect(front).toMatchObject({ encoding: 'utf-8' });
    expect(front?.content).toContain('Refunds');
    expect(body.model.components.map(({ name }) => name)).toContain('Refunds');
  });

  it('gives an image of the team in Base64, and names one that is not in the store', async () => {
    const { access } = api.screens;
    const bytes = Uint8Array.from({ length: 40_000 }, (_, place) => place % 256);
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    const logoKey = `assets/${hash.slice(0, 32)}.png`;
    const faviconKey = `assets/${'0'.repeat(32)}.png`;
    await access.publishTarget.write(logoKey, bytes, resolvePublishHeaders(logoKey));
    await access.server.database.writeBatch([
      {
        sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.logoKey', ?1, '$.faviconKey', ?2)",
        values: [logoKey, faviconKey],
      },
    ]);
    const { body } = await api.call<IApiPreview>({ path: '/preview' });
    const logo = body.files.find(({ key }) => key === logoKey);
    expect(logo).toMatchObject({ content_type: 'image/png', encoding: 'base64' });
    expect(Uint8Array.from(Buffer.from(logo?.content ?? '', 'base64'))).toEqual(bytes);
    expect(body.missing_keys).toEqual([faviconKey]);
  });

  it('gives the public model alone with files=false, also to a caller that does not know the page', async () => {
    const { body: whole } = await api.call<IApiPreview>({ path: '/preview' });
    const headers = { Authorization: `OAuth ${api.key}` };
    const { status, body } = await api.send<IApiPreview>('/v1/pages/-/preview?files=false', {
      headers,
    });
    expect([status, body.page_id, body.files]).toEqual([200, 'page', []]);
    const withoutSerial = ({ serial: _, ...model }: ISiteModel): object => model;
    expect(withoutSerial(body.model)).toEqual(withoutSerial(whole.model));
  });

  it('refuses another value of files, another page, and a second drawing at the same time', async () => {
    expect((await api.call({ path: '/preview?files=maybe' })).status).toBe(400);
    const headers = { Authorization: `OAuth ${api.key}` };
    expect((await api.send('/v1/pages/other/preview', { headers })).status).toBe(404);
    const answers = await Promise.all([
      api.call({ path: '/preview' }),
      api.call({ path: '/preview' }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 429]);
    expect(answers.find(({ status }) => status === 429)?.headers.get('Retry-After')).toBe('3');
    expect((await api.call({ path: '/preview' })).status).toBe(200);
  });
});
