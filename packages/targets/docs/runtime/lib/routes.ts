import type { IDocsResource, IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type { IReferenceRoute } from '../interfaces/i-reference-route.js';

/** The language key of the language-neutral pages, which sit at the base path without a prefix. */
export const httpLanguage = 'http';

/**
 * Builds the URL path of a reference page: the base path, then the language unless it is `http`, then
 * `resources/<name>` for each resource level (`subresources/<name>` below the first), then `methods/<name>`.
 *
 * @param basePath - where the reference lives, for example `/api`.
 * @param language - the language the page documents.
 * @param resourceNames - the resource names from the top; empty for the overview.
 * @param methodName - the method name for a method page.
 * @returns the path from the site root, without `BASE_URL`.
 */
export function buildRoutePath(
  basePath: string,
  language: string,
  resourceNames: readonly string[],
  methodName?: string,
): string {
  const segments = resourceNames.map((name, index) =>
    index === 0 ? `resources/${name}` : `subresources/${name}`,
  );
  if (methodName !== undefined) {
    segments.push(`methods/${methodName}`);
  }
  const languageSegments = language === httpLanguage ? [] : [language];
  return [basePath, ...languageSegments, ...segments].join('/');
}

/**
 * Says whether a resource gets a page: it has methods or models, or a sub-resource that does.
 *
 * @param resource - the resource.
 * @returns `true` when it is documented.
 */
export function hasReferencePage(resource: IDocsResource): boolean {
  return (
    Object.keys(resource.methods).length > 0 ||
    Object.keys(resource.models).length > 0 ||
    Object.values(resource.subresources).some(hasReferencePage)
  );
}

/**
 * Lists a resource's pages and its sub-resources', depth first: the resource, its methods, then each sub-resource.
 *
 * @param basePath - where the reference lives.
 * @param language - the language being routed.
 * @param resource - the resource.
 * @param ancestors - the resource names above it.
 * @returns the routes, in order.
 */
function listResourceRoutes(
  basePath: string,
  language: string,
  resource: IDocsResource,
  ancestors: readonly string[],
): IReferenceRoute[] {
  const resourceNames = [...ancestors, resource.name];
  const toRoute = (kind: 'resource' | 'method', methodName?: string): IReferenceRoute => {
    const path = buildRoutePath(basePath, language, resourceNames, methodName);
    return {
      kind,
      language,
      slug: path.slice(basePath.length + 1),
      path,
      resourceNames,
      methodName,
    };
  };
  return [
    toRoute('resource'),
    ...Object.keys(resource.methods).map((methodName) => toRoute('method', methodName)),
    ...Object.values(resource.subresources)
      .filter(hasReferencePage)
      .flatMap((subresource) => listResourceRoutes(basePath, language, subresource, resourceNames)),
  ];
}

/**
 * Lists every page of the API reference: for each language in `docs.languages`, the overview, then each
 * documented resource and method.
 *
 * @param sdk - the SDK document.
 * @param basePath - where the reference lives, for example `/api`.
 * @returns the routes, languages in `docs.languages` order.
 */
export function buildReferenceRoutes(sdk: IDocsSdkJson, basePath: string): IReferenceRoute[] {
  return sdk.docs.languages.flatMap((language) => {
    const overview: IReferenceRoute = {
      kind: 'overview',
      language,
      slug: language === httpLanguage ? undefined : language,
      path: buildRoutePath(basePath, language, []),
      resourceNames: [],
      methodName: undefined,
    };
    const resources = Object.values(sdk.resources)
      .filter(hasReferencePage)
      .flatMap((resource) => listResourceRoutes(basePath, language, resource, []));
    return [overview, ...resources];
  });
}

/**
 * Finds a resource by its names from the top.
 *
 * @param sdk - the SDK document.
 * @param resourceNames - the names, for example `['accounts', 'cards']`.
 * @returns the resource, or `undefined` when there is none, as for the overview's empty names.
 */
export function findResource(
  sdk: IDocsSdkJson,
  resourceNames: readonly string[],
): IDocsResource | undefined {
  return resourceNames.reduce<IDocsResource | undefined>(
    (parent, name, index) => (index === 0 ? sdk.resources[name] : parent?.subresources[name]),
    undefined,
  );
}
