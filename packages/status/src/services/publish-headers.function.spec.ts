import { describe, expect, it } from 'vitest';

import { resolvePublishHeaders } from './publish-headers.function.js';

const pageCache = 'public, max-age=30, stale-if-error=86400';

describe('resolvePublishHeaders (F50, task 1732, appendix §E)', () => {
  it.each([
    ['index.html', 'text/html; charset=utf-8'],
    ['404.html', 'text/html; charset=utf-8'],
    ['history', 'text/html; charset=utf-8'],
    ['history/2026-12', 'text/html; charset=utf-8'],
    ['uptime', 'text/html; charset=utf-8'],
    ['incidents/k3j9x2m1q8zp', 'text/html; charset=utf-8'],
    ['history.rss', 'application/rss+xml; charset=utf-8'],
    ['history.atom', 'application/atom+xml; charset=utf-8'],
    ['maintenance.ics', 'text/calendar; charset=utf-8'],
    ['api/v2/incidents/k3j9x2m1q8zp.json', 'application/json'],
    ['live.json', 'application/json'],
    ['embed.js', 'text/javascript; charset=utf-8'],
    ['badge.svg', 'image/svg+xml'],
  ])('serves %s as %s, for half a minute', (key, contentType) => {
    expect(resolvePublishHeaders(key)).toEqual({ contentType, cacheControl: pageCache });
  });

  it.each([
    ['assets/0f3a.css', 'text/css; charset=utf-8'],
    ['assets/0f3a.js', 'text/javascript; charset=utf-8'],
    ['assets/0f3a.png', 'image/png'],
    ['assets/0f3a.jpg', 'image/jpeg'],
    ['assets/0f3a.jpeg', 'image/jpeg'],
    ['assets/0f3a.webp', 'image/webp'],
    ['assets/0f3a.ico', 'image/x-icon'],
    ['assets/0f3a.woff2', 'font/woff2'],
    ['assets/0f3a.bin', 'application/octet-stream'],
  ])('serves %s as %s, for a year', (key, contentType) => {
    expect(resolvePublishHeaders(key)).toEqual({
      contentType,
      cacheControl: 'public, max-age=31536000',
    });
  });
});
