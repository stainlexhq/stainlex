import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AdminAccess } from '../test-support/admin-access.spec-support.js';
import { AdminAssetService } from './admin-asset.service.js';
import { PageBrandService } from './page-brand.service.js';
import { TeamImageService } from './team-image.service.js';

const origin = 'https://admin.example.com';

let access: AdminAccess;

beforeEach(async () => {
  access = await AdminAccess.open();
});

afterEach(async () => {
  await access.close();
});

describe('AdminAssetService (F50, task 1745)', () => {
  it('serves its own assets by hash and nothing else from disk', async () => {
    const assets = await AdminAssetService.create();
    const handler = await access.buildAdminHandler();
    const get = async (path: string): Promise<Response> =>
      handler.handle(new Request(`${origin}${path}`), '10.0.0.2');

    const style = await get(assets.stylePath);
    const styleText = await style.clone().text();
    const digest = await crypto.subtle.digest('SHA-256', await style.clone().arrayBuffer());
    const hash = Buffer.from(digest).toString('hex').slice(0, 32);
    expect(assets.stylePath).toBe(`/assets/${hash}.css`);
    expect(style.headers.get('Content-Type')).toBe('text/css; charset=utf-8');
    expect(style.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');

    const fontPaths = [...styleText.matchAll(/url\('(\/assets\/[^']+)'\)/g)].map(
      ([, path]) => path,
    );
    expect(fontPaths).toHaveLength(2);
    for (const path of [...fontPaths, assets.scriptPath, '/favicon.ico']) {
      expect((await get(path ?? '')).status).toBe(200);
    }

    const otherPaths = [
      `/assets/${'0'.repeat(32)}.css`,
      assets.stylePath.replace('.css', '.js'),
      '/assets/..%2f..%2fpackage.json',
      '/assets/%2e%2e%5cpackage.json',
      '/assets/../package.json',
      '/assets//etc/passwd.css',
      '/package.json',
    ];
    for (const path of otherPaths) {
      expect((await get(path)).status).toBe(404);
    }
  });

  it('writes no address of another host into the style', async () => {
    const assets = await AdminAssetService.create();
    const [route] = assets.buildRoutes(
      new TeamImageService(access.publishTarget),
      new PageBrandService(access.server.store.reader),
    );
    const response = await route?.handle(new Request(`${origin}${assets.stylePath}`), {
      clientAddress: '10.0.0.2',
      parameters: new Map(),
    });
    const loaded = [...((await response?.text()) ?? '').matchAll(/url\(["']?([^"')]+)/g)];

    expect(loaded.length).toBeGreaterThan(2);
    for (const [, address = ''] of loaded) {
      expect(address).toMatch(/^(?:\/assets\/|data:image\/svg\+xml,)/);
    }
  });
});
