/**
 * The sidebar shapes the runtime builds, written to match Starlight's route data (`StarlightRouteData['sidebar']`)
 * without importing it, so the route and sidebar code can be unit-tested outside a site. The sidebar middleware
 * assigns them to Starlight's own types, which `tsc` checks in a real site.
 */

/** A badge on a sidebar entry. The runtime never sets one; it passes along those the user's sidebar has. */
export interface ISidebarBadge {
  readonly text: string;
  readonly variant: string;
  readonly class?: string | undefined;
}

/** The HTML attributes of a link. */
export type SidebarLinkAttributes = Readonly<Record<string, string | number | boolean | undefined>>;

/** One link of the sidebar a page renders. */
export interface ISidebarLinkEntry {
  readonly type: 'link';
  readonly label: string;
  readonly href: string;
  readonly isCurrent: boolean;
  readonly badge: ISidebarBadge | undefined;
  readonly attrs: SidebarLinkAttributes;
}

/** One group of the sidebar a page renders. */
export interface ISidebarGroupEntry {
  readonly type: 'group';
  readonly label: string;
  entries: SidebarRouteEntry[];
  readonly collapsed: boolean;
  readonly badge: ISidebarBadge | undefined;
}

/** One entry of the sidebar a page renders. */
export type SidebarRouteEntry = ISidebarLinkEntry | ISidebarGroupEntry;

/** The API reference group as Starlight's config takes it: one link per language. */
export interface IApiSidebarGroup {
  label: string;
  items: { label: string; link: string }[];
}

/** The previous and next links of a page. */
export interface ISidebarPagination {
  readonly prev: ISidebarLinkEntry | undefined;
  readonly next: ISidebarLinkEntry | undefined;
}

/** What `applyApiSidebar` decides for a page. */
export interface IApiSidebarOutcome {
  /** The sidebar to render. */
  readonly sidebar: SidebarRouteEntry[];
  /** The previous and next links within the reference; `undefined` outside it, where Starlight's stand. */
  readonly pagination: ISidebarPagination | undefined;
}
