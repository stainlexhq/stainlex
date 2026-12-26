import type { APIRoute, GetStaticPaths } from 'astro';

import type { IMarkdownRouteProps } from '../interfaces/i-markdown-route-props.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';
import { createUrlResolver } from './links.js';
import { printReferencePage } from './markdown.js';
import { buildReferenceRoutes } from './routes.js';
import { options } from './runtime-options.js';
import { modelLocations, sdk } from './sdk.js';

/**
 * Lists the reference pages that have a twin at a path built from a rest parameter.
 *
 * @param includeOverview - whether to include the HTTP overview, whose `slug` is `undefined`: `<base>/index.md`
 *   has it, `<base>/[...slug].md` cannot.
 * @returns the static paths.
 */
export function listMarkdownPaths(includeOverview: boolean): ReturnType<GetStaticPaths> {
  return buildReferenceRoutes(sdk, options.basePath)
    .filter((route) => includeOverview || route.slug !== undefined)
    .map((route) => ({ params: { slug: route.slug }, props: { route } }));
}

/**
 * Serves a reference page as Markdown. The `<base>.md` route has no props, and is the HTTP overview.
 *
 * @param route - the page; `undefined` for the HTTP overview.
 * @param site - Astro's `site`.
 * @returns the Markdown response.
 */
export function serveReferenceMarkdown(
  route: IReferenceRoute | undefined,
  site: URL | undefined,
): Response {
  const page = route ?? buildReferenceRoutes(sdk, options.basePath)[0];
  if (page === undefined) {
    throw new Error('Docs/RouteMissing: the SDK document lists no reference page.');
  }
  const toUrl = createUrlResolver(import.meta.env.BASE_URL, site?.origin);
  const markdown = printReferencePage(page, {
    sdk,
    language: page.language,
    basePath: options.basePath,
    modelLocations,
    toHref: (path) => toUrl(`${path}/index.md`),
  });
  return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}

/** The endpoint of every Markdown twin route. */
export const GET: APIRoute<IMarkdownRouteProps> = ({ props, site }) =>
  serveReferenceMarkdown(props.route, site);
