/**
 * Percent-encodes one path segment, keeping `$` (as in `$client`) readable.
 *
 * @param segment - a name from the config.
 * @returns the segment as a URL carries it.
 */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replaceAll('%24', '$');
}

/**
 * Builds the function that turns a path from the site root into the link a twin or `llms.txt` holds: prefixed with
 * `BASE_URL`, and absolute when Astro's `site` is set.
 *
 * @param baseUrl - `import.meta.env.BASE_URL`.
 * @param site - Astro's `site` (an origin, with or without a path), or `undefined`.
 * @returns the resolver; a path without a leading slash is taken as relative to the base.
 */
export function createUrlResolver(
  baseUrl: string,
  site: string | undefined,
): (path: string) => string {
  const trimmedBase = baseUrl.replace(/\/$/u, '');
  return (path) => {
    const encoded = path.split('/').map(encodeSegment).join('/');
    const rooted = encoded.startsWith('/')
      ? `${trimmedBase}${encoded}`
      : `${trimmedBase}/${encoded}`;
    return site === undefined ? rooted : new URL(rooted, site).href;
  };
}
