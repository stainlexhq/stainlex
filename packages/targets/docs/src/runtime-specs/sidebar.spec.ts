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
      { label: 'TypeScript', link: '/api/typescript/' },
      { label: 'Python', link: '/api/python/' },
      { label: 'HTTP', link: '/api/' },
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
    const hrefs: string[] = [];
    const walk = (list: typeof entries): void =>
      list.forEach((entry) =>
        entry.type === 'link' ? hrefs.push(entry.href) : walk(entry.entries),
      );
    walk(entries);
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
  const languageGroup: SidebarRouteEntry = {
    type: 'group',
    label: apiReferenceLabel,
    collapsed: false,
    badge: undefined,
    entries: [],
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
    const { pagination } = applyApiSidebar([guide], sdk, '/api', '/docs/', '/docs/intro/');
    expect(pagination).toBeUndefined();
  });
});
