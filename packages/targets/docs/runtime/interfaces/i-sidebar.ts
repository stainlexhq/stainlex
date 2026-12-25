/**
 * The sidebar shapes the runtime builds, written to match Starlight's route data (`StarlightRouteData['sidebar']`)
 * without importing it, so the route and sidebar code can be unit-tested outside a site. The sidebar middleware
 * assigns them to Starlight's own types, which `tsc` checks in a real site.
 */

/** One link of the sidebar a page renders. */
export interface ISidebarLinkEntry {
  readonly type: 'link';
  readonly label: string;
  readonly href: string;
  readonly isCurrent: boolean;
  readonly badge: undefined;
  readonly attrs: Readonly<Record<string, never>>;
}

/** One group of the sidebar a page renders. */
export interface ISidebarGroupEntry {
  readonly type: 'group';
  readonly label: string;
  entries: SidebarRouteEntry[];
  readonly collapsed: boolean;
  readonly badge: undefined;
}

/** One entry of the sidebar a page renders. */
export type SidebarRouteEntry = ISidebarLinkEntry | ISidebarGroupEntry;

/** One language's link in the API reference group, as Starlight's config takes it. */
export interface IApiSidebarLink {
  label: string;
  link: string;
  attrs: Record<string, string>;
}

/** The API reference group as Starlight's config takes it: one link per language. */
export interface IApiSidebarGroup {
  label: string;
  items: IApiSidebarLink[];
}

/** The previous and next links of a page. */
export interface ISidebarPagination {
  readonly prev: ISidebarLinkEntry | undefined;
  readonly next: ISidebarLinkEntry | undefined;
}

/**
 * What `applyApiSidebar` decides for a page.
 *
 * @typeParam TEntry - the entries Starlight built, which are passed along untouched.
 */
export interface IApiSidebarOutcome<TEntry> {
  /** The sidebar to render. */
  readonly sidebar: Array<TEntry | SidebarRouteEntry>;
  /** The previous and next links within the reference; `undefined` outside it, where Starlight's stand. */
  readonly pagination: ISidebarPagination | undefined;
}
