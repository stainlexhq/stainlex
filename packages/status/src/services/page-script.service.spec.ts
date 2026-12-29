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
});
