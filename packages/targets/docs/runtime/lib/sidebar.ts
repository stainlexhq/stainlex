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

/**
 * The attribute on each language link of the API group. The route middleware finds the group by it, not by its label,
 * so a user's own group called `API reference` is left alone.
 */
export const apiGroupMarkerAttribute = 'data-stainlex-api';

/**
 * The label a user's sidebar entry carries to say where the API reference group goes. Starlight checks the config
 * before this plugin runs and requires a `link` on a label-only entry, so the entry is written
 * `{ label: 'stainlex:api', link: '/' }`; the link is replaced with the group.
 */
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
      attrs: { [apiGroupMarkerAttribute]: '' },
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
  const placed = replacePlaceholder(userSidebar, group);
  return placed ?? [group, ...userSidebar];
}

/**
 * Says whether a config entry is the `stainlex:api` placeholder.
 *
 * @param entry - a sidebar config entry.
 * @returns `true` for an object labelled `stainlex:api`.
 */
function isPlaceholder(entry: unknown): boolean {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'label' in entry &&
    entry.label === apiPlaceholderLabel
  );
}

/**
 * Replaces the placeholder with the group, at any depth of the config sidebar.
 *
 * @param items - the entries of one level.
 * @param group - the group.
 * @returns the new entries, or `undefined` when the placeholder is not in them or below them.
 */
function replacePlaceholder<TItem>(
  items: readonly TItem[],
  group: IApiSidebarGroup,
): (TItem | IApiSidebarGroup)[] | undefined {
  let found = false;
  const replaced = items.map((entry): TItem | IApiSidebarGroup => {
    if (isPlaceholder(entry)) {
      found = true;
      return group;
    }
    if (
      typeof entry === 'object' &&
      entry !== null &&
      'items' in entry &&
      Array.isArray(entry.items)
    ) {
      const nested = replacePlaceholder(entry.items, group);
      if (nested !== undefined) {
        found = true;
        return { ...entry, items: nested };
      }
    }
    return entry;
  });
  return found ? replaced : undefined;
}

/** What a sidebar builder needs about the page being rendered. */
interface ISidebarScope {
  readonly basePath: string;
  readonly language: string;
  /** `BASE_URL` without a trailing slash. */
  readonly baseUrl: string;
  /** Whether links end in `/`: not when Astro's `trailingSlash` is `never`. */
  readonly trailingSlash: boolean;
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
  const href = `${scope.baseUrl}${path}${scope.trailingSlash ? '/' : ''}`;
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
 * @param trailingSlash - whether links end in `/`.
 * @returns the entries, every `href` prefixed with `baseUrl`.
 */
export function buildLanguageSidebar(
  sdk: IDocsSdkJson,
  language: string,
  basePath: string,
  baseUrl: string,
  currentPath: string,
  trailingSlash = true,
): SidebarRouteEntry[] {
  const scope: ISidebarScope = {
    basePath,
    language,
    baseUrl: baseUrl.replace(/\/$/u, ''),
    trailingSlash,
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
 * Says whether a sidebar entry is the API reference group: a group with a link that carries the marker attribute.
 *
 * @param entry - an entry of Starlight's sidebar.
 * @returns `true` for the group `stainlexDocs()` put in the config.
 */
function isApiReferenceGroup(entry: unknown): boolean {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'type' in entry &&
    entry.type === 'group' &&
    'entries' in entry &&
    Array.isArray(entry.entries) &&
    entry.entries.some(
      (child: unknown) =>
        typeof child === 'object' &&
        child !== null &&
        'attrs' in child &&
        typeof child.attrs === 'object' &&
        child.attrs !== null &&
        apiGroupMarkerAttribute in child.attrs,
    )
  );
}

/**
 * Replaces the API reference group with another entry, at any depth of the sidebar Starlight built.
 *
 * @param entries - the entries of one level.
 * @param group - what takes the group's place.
 * @returns the new entries, or `undefined` when the group is not in them or below them.
 */
function replaceApiGroup<TEntry>(
  entries: readonly TEntry[],
  group: SidebarRouteEntry,
): (TEntry | SidebarRouteEntry)[] | undefined {
  let found = false;
  const replaced = entries.map((entry): TEntry | SidebarRouteEntry => {
    if (isApiReferenceGroup(entry)) {
      found = true;
      return group;
    }
    if (
      typeof entry === 'object' &&
      entry !== null &&
      'entries' in entry &&
      Array.isArray(entry.entries)
    ) {
      const nested = replaceApiGroup(entry.entries, group);
      if (nested !== undefined) {
        found = true;
        return { ...entry, entries: nested };
      }
    }
    return entry;
  });
  return found ? replaced : undefined;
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
 * @param trailingSlash - whether links end in `/`.
 * @returns the sidebar and, inside the reference, the pagination.
 */
export function applyApiSidebar<TEntry>(
  sidebar: readonly TEntry[],
  sdk: IDocsSdkJson,
  basePath: string,
  baseUrl: string,
  pathname: string,
  trailingSlash = true,
): IApiSidebarOutcome<TEntry> {
  const trimmedBase = baseUrl.replace(/\/$/u, '');
  const pagePath = pathname.slice(trimmedBase.length).replace(/\/$/u, '');
  const language = resolveReferenceLanguage(sdk, basePath, pagePath);
  const tree =
    language === undefined
      ? undefined
      : buildLanguageSidebar(sdk, language, basePath, trimmedBase, pathname, trailingSlash);
  const languageLinks: SidebarRouteEntry[] = sdk.docs.languages.map((key) =>
    toLink(
      {
        basePath,
        language: key,
        baseUrl: trimmedBase,
        trailingSlash,
        currentPath: pathname.replace(/\/$/u, ''),
      },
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
  const placed: (TEntry | SidebarRouteEntry)[] = replaceApiGroup(sidebar, group) ?? [
    group,
    ...sidebar,
  ];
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
