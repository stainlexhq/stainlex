import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { PageScriptService } from './page-script.service.js';

describe('PageScriptService (F50, task 1737)', () => {
  it('names the script by the hash of its text', async () => {
    const { key, text } = await new PageScriptService().createPageScript();

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    expect(key).toBe(`assets/${Buffer.from(digest).toString('hex').slice(0, 32)}.js`);
  });

  it('stays under 6 KB compressed and needs nothing the content policy refuses', async () => {
    const { text } = await new PageScriptService().createPageScript();

    expect(gzipSync(text).length).toBeLessThan(6 * 1024);
    expect(text).not.toMatch(/\beval\(|\bnew Function\b|\bimport\(|innerHTML|https?:/);
  });

  it('gives 404.html a small script of its own, so that no other page changes with it (task 1907)', async () => {
    const scripts = new PageScriptService();
    const { key, text } = await scripts.createNotFoundScript();

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    expect(key).toBe(`assets/${Buffer.from(digest).toString('hex').slice(0, 32)}.js`);
    expect(key).not.toBe((await scripts.createPageScript()).key);
    expect(text.length).toBeLessThan(1024);
    expect(text).not.toMatch(/\beval\(|\bnew Function\b|\bimport\(|innerHTML|https?:/);
  });
});
