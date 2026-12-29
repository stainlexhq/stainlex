import { describe, expect, it } from 'vitest';

import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import { PageAssetService } from './page-asset.service.js';

const service = new PageAssetService();
const { page } = createGoodDayModel();

/** @returns the text of the stylesheet. */
async function readStyle(accentColour: string | null): Promise<string> {
  const { files, styleKey } = await service.createAssets({ ...page, accentColour });
  return new TextDecoder().decode(files.find(({ key }) => key === styleKey)?.body);
}

describe('PageAssetService (F50, task 1733)', () => {
  it('names every file by its hash, and the style names only files beside it', async () => {
    const { files, iconKey } = await service.createAssets(page);

    for (const { key, body } of files) {
      const digest = await crypto.subtle.digest('SHA-256', body);
      const hash = Buffer.from(digest).toString('hex').slice(0, 32);
      expect(key).toMatch(new RegExp(`^assets/${hash}\\.(css|svg|woff2)$`));
    }
    const addresses = [...(await readStyle(null)).matchAll(/url\('([^']*)'\)/g)].map(
      ([, address = '']) => `assets/${address}`,
    );
    expect(addresses).toHaveLength(2);
    expect(files.map(({ key }) => key)).toEqual(expect.arrayContaining([...addresses, iconKey]));
  });

  it("takes the team's own icon and accent colour, and nothing that is not a colour", async () => {
    const own = await service.createAssets({ ...page, faviconKey: 'assets/0e.png' });

    expect(own.iconKey).toBe('assets/0e.png');
    expect(own.files.some(({ key }) => key.endsWith('.svg'))).toBe(false);
    expect(await readStyle('#3b2fb8')).toMatch(
      /:root \{ --status-accent: light-dark\(#3b2fb8, #[\da-f]{6}\); --status-focus: /,
    );
    expect(await readStyle('#3b2fb8')).toMatch(
      /\n\.is-degraded, \.is-partial, \.is-major \{ --status-glow: light-dark\(rgb\(59 47 184 \/ 0\.\d+\), /,
    );
    expect(await readStyle('red; } body { display: none')).toBe(await readStyle(null));
  });
});
