import type { IDocsResource } from '../interfaces/i-docs-sdk-json.js';
import type {
  IPageSection,
  IResourceEntry,
  IResourcePage,
} from '../interfaces/i-reference-page.js';
import type { IReferenceScope } from '../interfaces/i-reference-scope.js';
import { isMethodAvailable } from './availability.js';
import { buildDeclarationNodes, modelDeclarationSuffix } from './declaration-tree.js';
import { splitEndpoint } from './method-page.js';
import { resolveModelHref } from './page-links.js';
import { buildRoutePath, hasReferencePage } from './routes.js';

/** The sections of a resource's page, in page order, by the part they show. */
export const resourceSections = {
  methods: { id: 'methods', title: 'Methods' },
  subresources: { id: 'sub-resources', title: 'Sub-resources' },
  models: { id: 'models', title: 'Models' },
} as const satisfies Record<keyof IResourcePage, IPageSection>;

/**
 * Lists the resources of one level that have a page.
 *
 * @param resources - the level's resources, by name.
 * @param ancestors - the resource names above them.
 * @param scope - what the page is rendered with.
 * @returns one entry per resource, in model order.
 */
export function listResourceEntries(
  resources: Readonly<Record<string, IDocsResource>>,
  ancestors: readonly string[],
  scope: IReferenceScope,
): IResourceEntry[] {
  return Object.values(resources)
    .filter(hasReferencePage)
    .map((resource) => ({
      title: resource.title,
      href: scope.toHref(
        buildRoutePath(scope.basePath, scope.language, [...ancestors, resource.name]),
      ),
      methodCount: Object.keys(resource.methods).length,
    }));
}

/**
 * Collects what a resource's page shows in one language.
 *
 * @param resource - the resource.
 * @param resourceNames - its name and those above it, from the top.
 * @param scope - what the page is rendered with.
 * @returns the page's content.
 */
export function buildResourcePage(
  resource: IDocsResource,
  resourceNames: readonly string[],
  scope: IReferenceScope,
): IResourcePage {
  const { basePath, language, modelLocations, sdk, toHref } = scope;
  return {
    methods: Object.values(resource.methods).map((method) => ({
      title: method.title,
      href: toHref(buildRoutePath(basePath, language, resourceNames, method.name)),
      endpoint: splitEndpoint(method.endpoint),
      summary: method.summary === method.title ? undefined : (method.summary ?? undefined),
      isDeprecated: method.deprecated !== false,
      isAvailable: isMethodAvailable(sdk, language, method.stainlessPath),
    })),
    subresources: listResourceEntries(resource.subresources, resourceNames, scope),
    models: Object.values(resource.models).map((model) => ({
      title: model.title,
      anchor: modelLocations.get(model.stainlessPath)?.anchor ?? '',
      declaration: buildDeclarationNodes(
        [`${model.stainlessPath}${modelDeclarationSuffix}`],
        sdk.decls[language] ?? {},
        (path) => resolveModelHref(path, scope),
      )[0],
    })),
  };
}

/**
 * Lists the sections a resource's page has, for its table of contents.
 *
 * @param page - the page's content.
 * @returns the sections that have something to show, in page order.
 */
export function listResourceSections(page: IResourcePage): IPageSection[] {
  return [
    ...(page.methods.length === 0 ? [] : [resourceSections.methods]),
    ...(page.subresources.length === 0 ? [] : [resourceSections.subresources]),
    ...(page.models.length === 0 ? [] : [resourceSections.models]),
  ];
}

/**
 * Lists the models of a resource's page, for its table of contents.
 *
 * @param page - the page's content.
 * @returns each model's section, below the `Models` one.
 */
export function listModelHeadings(page: IResourcePage): IPageSection[] {
  return page.models.map(({ anchor, title }) => ({ id: anchor, title }));
}
