import type { IHttpRequester, IMonitorHttpRequest } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { PublicPageSourceService } from './public-page-source.service.js';

const urls: string[] = [];
const requester: IHttpRequester = {
  send: ({ url }: IMonitorHttpRequest) => {
    urls.push(url);
    return Promise.resolve({
      ...{ status: 200, headers: {}, timeMs: 1, failure: null },
      body: new Uint8Array(),
    });
  },
};

describe('PublicPageSourceService (F50)', () => {
  it.each(['https://example.com/status', 'https://example.com/status///'])(
    'asks for a file under %s with one slash before its key',
    async (publicUrl) => {
      await new PublicPageSourceService(publicUrl, requester).readBytes('live.json');

      expect(urls.at(-1)).toBe('https://example.com/status/live.json');
    },
  );

  it('takes no longer for an address with many slashes in the middle', () => {
    const publicUrl = `https://example.com${'/'.repeat(100_000)}x`;
    const startedAt = performance.now();

    expect(new PublicPageSourceService(publicUrl, requester).address).toBe(publicUrl);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
