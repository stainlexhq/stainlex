import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AdminAccess, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { ScreenBrowser, testPage } from '../test-support/screen-browser.spec-support.js';

type Row = Record<string, string | number | null>;

const dayMs = 24 * 60 * 60 * 1000;
const keyForm = { action: 'makeKey', keyName: 'Deploy script', scope: 'write', lifetimeDays: '90' };

let access: AdminAccess;
let send: ITestServer['send'];
let browser: ScreenBrowser;

beforeEach(async () => {
  access = await AdminAccess.open();
  await access.server.database.writeBatch([testPage]);
  send = await access.openAdmin();
  await signIn();
});

afterEach(async () => {
  await access.close();
});

/** Signs the owner in, and opens the screen with the keys. */
async function signIn(): Promise<void> {
  browser = new ScreenBrowser(send, await access.signIn('owner'));
  await browser.open('/people');
}

function readTable(name: string): Promise<Row[]> {
  return access.server.store.reader.readAll<Row>({
    sql: `SELECT * FROM ${name} ORDER BY rowid`,
    values: [],
  });
}

/** @returns the key that a page shows; empty when it shows none. */
function findKey(html: string): string {
  return /<textarea[^>]*readonly[^>]*>\n([\w-]{43})<\/textarea>/.exec(html)?.[1] ?? '';
}

describe('ApiKeyService (F50, task 1759)', () => {
  it('shows a key once and stores its hash', async () => {
    const answer = await browser.submit('/people', keyForm);
    const key = findKey(await answer.text());
    const [row] = await readTable('apiToken');
    const stored = JSON.stringify([await readTable('apiToken'), await readTable('change')]);

    expect([answer.status, key.length]).toEqual([200, 43]);
    expect(answer.headers.get('Cache-Control')).toBe('no-store');
    expect(row).toMatchObject({
      name: 'Deploy script',
      scope: 'write',
      createdBy: 'owner',
      tokenHash: createHash('sha256').update(key).digest('hex'),
      revokedAt: null,
    });
    expect(stored).not.toContain(key);
    expect(await browser.open('/people')).not.toContain(key);
  });

  it('makes no second key of a form that is sent twice, and does not pretend to know the first', async () => {
    await browser.submit('/people', keyForm);
    const again = await browser.submit('/people', keyForm);
    const html = await again.text();

    expect(again.status).toBe(409);
    expect(findKey(html)).toBe('');
    expect(html).toContain('was made already');
    expect(await readTable('apiToken')).toHaveLength(1);
  });

  it('ends a key within a year', async () => {
    const nowMs = access.clock.now().getTime();
    await browser.submit('/people', { ...keyForm, lifetimeDays: '365' });

    expect(await readTable('apiToken')).toEqual([
      expect.objectContaining({ createdAt: nowMs, expiresAt: nowMs + 365 * dayMs }),
    ]);
    for (const lifetimeDays of ['366', '0', '-1', '1e9', '']) {
      const answer = await browser.submit('/people', { ...keyForm, lifetimeDays });
      expect(answer.status, lifetimeDays).toBe(422);
    }
    expect(await readTable('apiToken')).toHaveLength(1);

    access.clock.advance(364 * dayMs);
    await signIn();
    expect(browser.html).toContain('End this key');
    access.clock.advance(dayMs);
    await signIn();
    expect(browser.html).not.toContain('End this key');
  });

  it('asks for a name and a scope', async () => {
    const answer = await browser.submit('/people', { ...keyForm, keyName: ' ', scope: 'king' });
    const html = await answer.text();

    expect(answer.status).toBe(422);
    expect(html).toContain('Write a name.');
    expect(html).toContain('Choose one.');
    expect(await readTable('apiToken')).toEqual([]);
  });

  it('ends a key at once, and writes both into the log with who did it', async () => {
    await browser.submit('/people', keyForm);
    const [{ id } = {}] = await readTable('apiToken');
    const end = { action: 'endKey', keyId: String(id) };

    for (let presses = 0; presses < 2; presses += 1) {
      await browser.open('/people');
      expect((await browser.submit('/people', end)).status).toBe(303);
    }

    expect(await readTable('apiToken')).toEqual([
      expect.objectContaining({ revokedAt: access.clock.now().getTime() }),
    ]);
    const changes = await readTable('change');
    expect(changes.map(({ actorId, action, targetId }) => [actorId, action, targetId])).toEqual([
      ['owner', 'makeKey', id],
      ['owner', 'endKey', id],
    ]);
    expect((await browser.submit('/people', { ...end, keyId: 'none' })).status).toBe(404);
  });
});
