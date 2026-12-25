import type { IDocsResource, IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type {
  IApiSidebarGroup,
  IApiSidebarOutcome,
  ISidebarLinkEntry,
  SidebarRouteEntry,
} from '../interfaces/i-sidebar.js';
import { resolveLanguageLabel } from './languages.js';
import { buildRoutePath, hasReferencePage } from './routes.js';

/** The label of the API reference group. The route middleware finds the group by it. */
export const apiReferenceLabel = 'API reference';

/** The label a user's sidebar entry carries to say where the API reference group goes. */
export const apiPlaceholderLabel = 'stainlex:api';

/**
 * Builds the group the config holds: one link per language, so a page's sidebar never carries the whole
 * tree of every language. The route middleware swaps in the current language's tree on reference pages.
 *
 * @param sdk - the SDK document.
 * @param basePath - where the reference lives.
 * @returns the group; Starlight prefixes its links with `base` itself.
 */
export function buildApiSidebarGroup(sdk: IDocsSdkJson, basePath: string): IApiSidebarGroup {
  return {
    label: apiReferenceLabel,
    items: sdk.docs.languages.map((language) => ({
      label: resolveLanguageLabel(language),
      link: `${buildRoutePath(basePath, language, [])}/`,
    })),
  };
}

/**
 * Puts the API group into a user's sidebar: in place of the entry labelled `stainlex:api`, else first.
 *
 * @param userSidebar - the sidebar the user configured; absent when Starlight should generate it.
 * @param group - the group to place.
 * @returns the new sidebar, or `undefined` for an absent one: Starlight then generates the guides, and the
 *   route middleware adds the group.
 */
export function placeApiSidebarGroup<TItem>(
  userSidebar: readonly TItem[] | undefined,
  group: IApiSidebarGroup,
): (TItem | IApiSidebarGroup)[] | undefined {
  if (userSidebar === undefined) {
    return undefined;
  }
  const isPlaceholder = (entry: unknown): boolean =>
    typeof entry === 'object' &&
    entry !== null &&
    'label' in entry &&
    entry.label === apiPlaceholderLabel;
  if (!userSidebar.some(isPlaceholder)) {
    return [group, ...userSidebar];
  }
  return userSidebar.map((entry) => (isPlaceholder(entry) ? group : entry));
}

/** What a sidebar builder needs about the page being rendered. */
interface ISidebarScope {
  readonly basePath: string;
  readonly language: string;
  /** `BASE_URL` without a trailing slash. */
  readonly baseUrl: string;
  /** The current page's path as rendered, with `baseUrl`, without a trailing slash. */
  readonly currentPath: string;
}

/**
 * Builds a link entry.
 *
 * @param scope - the page being rendered.
 * @param label - the link text.
 * @param path - the target's path from the site root, without `BASE_URL`.
 * @returns the entry.
 */
function toLink(scope: ISidebarScope, label: string, path: string): SidebarRouteEntry {
  const href = `${scope.baseUrl}${path}/`;
  return {
    type: 'link',
    label,
    href,
    isCurrent: `${scope.baseUrl}${path}` === scope.currentPath,
    badge: undefined,
    attrs: {},
  };
}

/**
 * Says whether the current page is the given page or below it.
 *
 * @param scope - the page being rendered.
 * @param path - a page's path from the site root, without `BASE_URL`.
 * @returns `true` when the current page is `path` or one of its children.
 */
function isWithin(scope: ISidebarScope, path: string): boolean {
  const current = scope.currentPath.slice(scope.baseUrl.length);
  return current === path || current.startsWith(`${path}/`);
}

/**
 * Builds the entry of one resource: a group holding its overview, methods and sub-resources when the current
 * page is inside it, else one link to its overview.
 *
 * @param scope - the page being rendered.
 * @param resource - the resource.
 * @param ancestors - the resource names above it.
 * @returns the entry.
 */
function toResourceEntry(
  scope: ISidebarScope,
  resource: IDocsResource,
  ancestors: readonly string[],
): SidebarRouteEntry {
  const names = [...ancestors, resource.name];
  const resourcePath = buildRoutePath(scope.basePath, scope.language, names);
  if (!isWithin(scope, resourcePath)) {
    return toLink(scope, resource.title, resourcePath);
  }
  return {
    type: 'group',
    label: resource.title,
    collapsed: false,
    badge: undefined,
    entries: [
      toLink(scope, 'Overview', resourcePath),
      ...Object.values(resource.methods).map((method) =>
        toLink(
          scope,
          method.title,
          buildRoutePath(scope.basePath, scope.language, names, method.name),
        ),
      ),
      ...Object.values(resource.subresources)
        .filter(hasReferencePage)
        .map((subresource) => toResourceEntry(scope, subresource, names)),
    ],
  };
}

/**
 * Builds the sidebar of the reference for one language: the overview, then each top resource. Only the resource
 * the page is in is expanded, so a page's sidebar stays small however large the API is.
 *
 * @param sdk - the SDK document.
 * @param language - the language of the page.
 * @param basePath - where the reference lives.
 * @param baseUrl - `import.meta.env.BASE_URL`; a trailing slash is ignored.
 * @param currentPath - the current page's pathname as rendered, with `baseUrl`.
 * @returns the entries, every `href` prefixed with `baseUrl`.
 */
export function buildLanguageSidebar(
  sdk: IDocsSdkJson,
  language: string,
  basePath: string,
  baseUrl: string,
  currentPath: string,
): SidebarRouteEntry[] {
  const scope: ISidebarScope = {
    basePath,
    language,
    baseUrl: baseUrl.replace(/\/$/u, ''),
    currentPath: currentPath.replace(/\/$/u, ''),
  };
  return [
    toLink(scope, 'Overview', buildRoutePath(basePath, language, [])),
    ...Object.values(sdk.resources)
      .filter(hasReferencePage)
      .map((resource) => toResourceEntry(scope, resource, [])),
  ];
}

/**
 * Finds the language a reference page documents from its path.
 *
 * @param sdk - the SDK document.
 * @param basePath - where the reference lives.
 * @param pagePath - the page's path without `BASE_URL`, trailing slash removed.
 * @returns the language, or `undefined` when the page is not in the reference.
 */
function resolveReferenceLanguage(
  sdk: IDocsSdkJson,
  basePath: string,
  pagePath: string,
): string | undefined {
  if (pagePath !== basePath && !pagePath.startsWith(`${basePath}/`)) {
    return undefined;
  }
  const firstSegment = pagePath.slice(basePath.length + 1).split('/')[0] ?? '';
  return sdk.docs.languages.includes(firstSegment) ? firstSegment : 'http';
}

/**
 * Says whether a sidebar entry is the API reference group.
 *
 * @param entry - an entry of Starlight's sidebar.
 * @returns `true` for the group labelled `API reference`.
 */
function isApiReferenceGroup(entry: unknown): boolean {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'type' in entry &&
    entry.type === 'group' &&
    'label' in entry &&
    entry.label === apiReferenceLabel
  );
}

/**
 * Lists the links of a sidebar tree in reading order.
 *
 * @param entries - the entries.
 * @returns every link, depth first.
 */
function flattenLinks(entries: readonly SidebarRouteEntry[]): ISidebarLinkEntry[] {
  return entries.flatMap((entry) =>
    entry.type === 'link' ? [entry] : flattenLinks(entry.entries),
  );
}

/**
 * Applies the API reference to the sidebar Starlight built for a page: adds the group first when it is missing
 * (the user configured no sidebar), and on a reference page swaps the group's language links for the current
 * language's tree and links the neighbours as previous and next.
 *
 * @param sidebar - Starlight's sidebar for the page.
 * @param sdk - the SDK document.
 * @param basePath - where the reference lives.
 * @param baseUrl - `import.meta.env.BASE_URL`.
 * @param pathname - the page's pathname as rendered, with `baseUrl`.
 * @returns the sidebar and, inside the reference, the pagination.
 */
export function applyApiSidebar<TEntry>(
  sidebar: readonly TEntry[],
  sdk: IDocsSdkJson,
  basePath: string,
  baseUrl: string,
  pathname: string,
): IApiSidebarOutcome<TEntry> {
  const trimmedBase = baseUrl.replace(/\/$/u, '');
  const pagePath = pathname.slice(trimmedBase.length).replace(/\/$/u, '');
  const language = resolveReferenceLanguage(sdk, basePath, pagePath);
  const existing = sidebar.find(isApiReferenceGroup);
  const tree =
    language === undefined
      ? undefined
      : buildLanguageSidebar(sdk, language, basePath, trimmedBase, pathname);
  const languageLinks: SidebarRouteEntry[] = sdk.docs.languages.map((key) =>
    toLink(
      { basePath, language: key, baseUrl: trimmedBase, currentPath: pathname.replace(/\/$/u, '') },
      resolveLanguageLabel(key),
      buildRoutePath(basePath, key, []),
    ),
  );
  const group: SidebarRouteEntry = {
    type: 'group',
    label: apiReferenceLabel,
    collapsed: tree === undefined,
    badge: undefined,
    entries: tree ?? languageLinks,
  };
  const placed: (TEntry | SidebarRouteEntry)[] =
    existing === undefined
      ? [group, ...sidebar]
      : sidebar.map((entry) => (entry === existing ? group : entry));
  if (tree === undefined) {
    return { sidebar: placed, pagination: undefined };
  }
  const links = flattenLinks(tree);
  const index = links.findIndex((link) => link.isCurrent);
  return {
    sidebar: placed,
    pagination: { prev: index > 0 ? links[index - 1] : undefined, next: links[index + 1] },
  };
}
