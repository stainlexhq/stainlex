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
    const rooted = path.startsWith('/') ? `${trimmedBase}${path}` : `${trimmedBase}/${path}`;
    return site === undefined ? rooted : new URL(rooted, site).href;
  };
}
