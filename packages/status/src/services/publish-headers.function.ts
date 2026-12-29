import type { IPublishOptions } from '../interfaces/i-publish-options.js';

/** How long readers and a CDN keep a file; a change is seen everywhere about a minute after it (F50, part 1 §5.2). */
const pageCacheControl = 'public, max-age=30, stale-if-error=86400';

/** An asset is named by its hash, so it never changes: a year. */
const assetCacheControl = 'public, max-age=31536000';

const htmlType = 'text/html; charset=utf-8';

/** The media types of the files in appendix §E, by the ending of the key. */
const contentTypesByEnding = new Map([
  ['html', htmlType],
  ['json', 'application/json'],
  ['rss', 'application/rss+xml; charset=utf-8'],
  ['atom', 'application/atom+xml; charset=utf-8'],
  ['ics', 'text/calendar; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['js', 'text/javascript; charset=utf-8'],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['ico', 'image/x-icon'],
  ['woff2', 'font/woff2'],
]);

/**
 * Decides the headers a file of the page is stored and served with (F50, appendix §E).
 *
 * @param key - the file's key; one without an ending, such as `incidents/<id>`, is a page.
 * @returns the media type and the cache header, to which a write adds its condition.
 */
export function resolvePublishHeaders(key: string): IPublishOptions {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const ending = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : 'html';
  return {
    contentType: contentTypesByEnding.get(ending) ?? 'application/octet-stream',
    cacheControl: key.startsWith('assets/') ? assetCacheControl : pageCacheControl,
  };
}
