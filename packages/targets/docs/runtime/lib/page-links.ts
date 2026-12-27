import type { ILanguageLink } from '../interfaces/i-reference-page.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';
import type { IReferenceScope } from '../interfaces/i-reference-scope.js';
import { resolveLanguageLabel } from './languages.js';
import { buildRoutePath } from './routes.js';

/**
 * Builds the function that turns a reference page's path into the link another page holds.
 *
 * @param baseUrl - `import.meta.env.BASE_URL`.
 * @param trailingSlash - whether links end in `/`: not when Astro's `trailingSlash` is `never`.
 * @returns the function; it takes a path from the site root, without `BASE_URL`.
 */
export function createPageLinker(
  baseUrl: string,
  trailingSlash: boolean,
): (path: string) => string {
  const trimmedBase = baseUrl.replace(/\/$/u, '');
  return (path) => `${trimmedBase}${path}${trailingSlash ? '/' : ''}`;
}

/**
 * Links a page to itself in every language, so the reader stays on the same resource or method.
 *
 * @param route - the page.
 * @param scope - what the page is rendered with.
 * @returns one link per language, in the site's language order.
 */
export function listLanguageLinks(route: IReferenceRoute, scope: IReferenceScope): ILanguageLink[] {
  return scope.sdk.docs.languages.map((language) => ({
    language,
    label: resolveLanguageLabel(language),
    href: scope.toHref(
      buildRoutePath(scope.basePath, language, route.resourceNames, route.methodName),
    ),
    isCurrent: language === route.language,
  }));
}

/**
 * Links to a model's section.
 *
 * @param modelPath - the model's `stainlessPath`.
 * @param scope - what the page is rendered with.
 * @returns the link, or `undefined` when no page shows the model.
 */
export function resolveModelHref(modelPath: string, scope: IReferenceScope): string | undefined {
  const location = scope.modelLocations.get(modelPath);
  if (location === undefined) {
    return undefined;
  }
  const page = buildRoutePath(scope.basePath, scope.language, location.resourceNames);
  return `${scope.toHref(page)}#${location.anchor}`;
}
