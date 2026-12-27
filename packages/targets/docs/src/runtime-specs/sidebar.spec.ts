import { describe, expect, it } from 'vitest';

import {
  applyApiSidebar,
  apiPlaceholderLabel,
  apiReferenceLabel,
  buildApiSidebarGroup,
  buildLanguageSidebar,
  placeApiSidebarGroup,
} from '../../runtime/lib/sidebar.js';
import type { SidebarRouteEntry } from '../../runtime/interfaces/i-sidebar.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const sdk = buildPetstoreSdkJson();

/** Lists every link target of a sidebar tree. */
function collectHrefs(entries: readonly SidebarRouteEntry[]): string[] {
  return entries.flatMap((entry) =>
    entry.type === 'link' ? [entry.href] : collectHrefs(entry.entries),
  );
}

describe('placeApiSidebarGroup', () => {
  const group = buildApiSidebarGroup(sdk, '/api');

  it('places the API group at the placeholder', () => {
    const sidebar = placeApiSidebarGroup(
      [
        { label: 'Intro', link: '/intro/' },
        { label: apiPlaceholderLabel, link: '/' },
        { label: 'End', link: '/end/' },
      ],
      group,
    );
    expect(sidebar?.map((entry) => entry.label)).toEqual(['Intro', apiReferenceLabel, 'End']);
  });

  it('puts the group first when the sidebar has no placeholder', () => {
    const sidebar = placeApiSidebarGroup([{ label: 'Intro', link: '/intro/' }], group);
    expect(sidebar?.map((entry) => entry.label)).toEqual([apiReferenceLabel, 'Intro']);
  });

  it('leaves an absent sidebar absent, so Starlight still generates the guides', () => {
    expect(placeApiSidebarGroup(undefined, group)).toBeUndefined();
  });

  it('links each language from the group, http at the base path', () => {
    expect(group.items).toEqual([
      { label: 'TypeScript', link: '/api/typescript/', attrs: { 'data-stainlex-api': '' } },
      { label: 'Python', link: '/api/python/', attrs: { 'data-stainlex-api': '' } },
      { label: 'HTTP', link: '/api/', attrs: { 'data-stainlex-api': '' } },
    ]);
  });
});

describe('buildLanguageSidebar', () => {
  it('prefixes every link with BASE_URL', () => {
    const entries = buildLanguageSidebar(
      sdk,
      'python',
      '/api',
      '/docs',
      '/docs/api/python/resources/pets/methods/create',
    );
    const hrefs = collectHrefs(entries);
    expect(hrefs.length).toBeGreaterThan(4);
    expect(hrefs.every((href) => href.startsWith('/docs/api/python'))).toBe(true);
  });

  it('expands only the resource the page is in', () => {
    const entries = buildLanguageSidebar(
      sdk,
      'http',
      '/api',
      '',
      '/api/resources/pets/methods/create',
    );
    const groups = entries.filter((entry) => entry.type === 'group');
    expect(groups.map((entry) => entry.label)).toEqual(['pets']);
    expect(entries.filter((entry) => entry.type === 'link').map((entry) => entry.label)).toEqual([
      'Overview',
      'store',
    ]);
  });

  it('marks the current page', () => {
    const entries = buildLanguageSidebar(
      sdk,
      'http',
      '/api',
      '',
      '/api/resources/pets/methods/list',
    );
    const group = entries.find((entry) => entry.type === 'group');
    const current =
      group?.type === 'group'
        ? group.entries.filter((entry) => entry.type === 'link' && entry.isCurrent)
        : [];
    expect(current.map((entry) => entry.label)).toEqual(['list']);
  });
});

describe('applyApiSidebar', () => {
  const guide: SidebarRouteEntry = {
    type: 'link',
    label: 'Intro',
    href: '/docs/intro/',
    isCurrent: false,
    badge: undefined,
    attrs: {},
  };
  const languageGroup = {
    type: 'group',
    label: apiReferenceLabel,
    collapsed: false,
    badge: undefined,
    entries: [
      {
        type: 'link',
        label: 'HTTP',
        href: '/docs/api/',
        isCurrent: false,
        badge: undefined,
        attrs: { 'data-stainlex-api': '' },
      },
    ],
  };

  it('adds the group first when Starlight generated the sidebar, and keeps the guides', () => {
    const { sidebar } = applyApiSidebar([guide], sdk, '/api', '/docs/', '/docs/intro/');
    expect(sidebar.map((entry) => entry.label)).toEqual([apiReferenceLabel, 'Intro']);
  });

  it('swaps in the current language tree on a reference page', () => {
    const { sidebar } = applyApiSidebar(
      [languageGroup, guide],
      sdk,
      '/api',
      '/docs/',
      '/docs/api/python/resources/store/methods/inventory/',
    );
    const group = sidebar[0];
    const labels = group?.type === 'group' ? group.entries.map((entry) => entry.label) : [];
    expect(labels).toEqual(['Overview', 'pets', 'store']);
    expect(sidebar[1]).toBe(guide);
  });

  it('links to the neighbours in the reference tree as previous and next', () => {
    const { pagination } = applyApiSidebar(
      [languageGroup],
      sdk,
      '/api',
      '/docs/',
      '/docs/api/resources/pets/methods/create/',
    );
    expect(pagination?.prev?.href).toBe('/docs/api/resources/pets/');
    expect(pagination?.next?.href).toBe('/docs/api/resources/pets/methods/list/');
  });

  it('leaves the sidebar and pagination alone outside the reference', () => {
    for (const path of ['/docs/intro/', '/docs/', '/docs/api-keys/']) {
      const { pagination } = applyApiSidebar([guide], sdk, '/api', '/docs/', path);
      expect(pagination, path).toBeUndefined();
    }
  });
});

describe('placing the group', () => {
  const group = buildApiSidebarGroup(sdk, '/api');

  it('finds the placeholder inside a user group', () => {
    const sidebar = placeApiSidebarGroup(
      [{ label: 'Guides', items: [{ label: apiPlaceholderLabel, link: '/' }, 'intro'] }],
      group,
    );
    expect(sidebar?.[0]).toEqual({ label: 'Guides', items: [group, 'intro'] });
  });

  it('leaves a user group called API reference alone and adds its own', () => {
    const userGroup = {
      type: 'group',
      label: apiReferenceLabel,
      collapsed: false,
      badge: undefined,
      entries: [],
    };
    const { sidebar } = applyApiSidebar([userGroup], sdk, '/api', '/docs/', '/docs/intro/');
    expect(sidebar).toHaveLength(2);
    expect(sidebar[1]).toBe(userGroup);
  });

  it('writes links without a trailing slash when trailingSlash is never', () => {
    const entries = buildLanguageSidebar(
      sdk,
      'http',
      '/api',
      '/docs',
      '/docs/api/resources/pets',
      false,
    );
    const hrefs = collectHrefs(entries);
    expect(hrefs).toContain('/docs/api/resources/pets/methods/create');
    expect(hrefs.some((href) => href.endsWith('/'))).toBe(false);
  });
});

describe('a placeholder inside a user group', () => {
  const group = buildApiSidebarGroup(sdk, '/api');
  const config = placeApiSidebarGroup(
    [{ label: 'Reference', items: [{ label: apiPlaceholderLabel, link: '/' }] }],
    group,
  );
  /** What Starlight makes of the nested config: the user's group holding ours, with its marked language links. */
  const routeSidebar = [
    {
      type: 'group',
      label: 'Reference',
      collapsed: false,
      badge: undefined,
      entries: [
        {
          type: 'group',
          label: apiReferenceLabel,
          collapsed: false,
          badge: undefined,
          entries: [
            {
              type: 'link',
              label: 'HTTP',
              href: '/docs/api/',
              isCurrent: false,
              badge: undefined,
              attrs: { 'data-stainlex-api': '' },
            },
          ],
        },
      ],
    },
  ];

  /** Counts the groups labelled `API reference` at any depth. */
  function countApiGroups(entries: readonly unknown[]): number {
    return entries.reduce<number>((sum, entry) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('entries' in entry) ||
        !Array.isArray(entry.entries)
      ) {
        return sum;
      }
      const own = 'label' in entry && entry.label === apiReferenceLabel ? 1 : 0;
      return sum + own + countApiGroups(entry.entries);
    }, 0);
  }

  it('is placed in the config at that depth', () => {
    expect(config).toEqual([{ label: 'Reference', items: [group] }]);
  });

  it('shows one API reference group on a guide page, where the user put it', () => {
    const { sidebar } = applyApiSidebar(routeSidebar, sdk, '/api', '/docs/', '/docs/intro/');
    expect(countApiGroups(sidebar)).toBe(1);
    expect(sidebar).toHaveLength(1);
  });

  it('swaps the current language tree into that group on a reference page', () => {
    const { sidebar } = applyApiSidebar(
      routeSidebar,
      sdk,
      '/api',
      '/docs/',
      '/docs/api/python/resources/store/methods/inventory/',
    );
    expect(countApiGroups(sidebar)).toBe(1);
    const outer = sidebar[0];
    const inner = typeof outer === 'object' && 'entries' in outer ? outer.entries[0] : undefined;
    const labels = inner?.type === 'group' ? inner.entries.map((entry) => entry.label) : [];
    expect(labels).toEqual(['Overview', 'pets', 'store']);
  });
});
