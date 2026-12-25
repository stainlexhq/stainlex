import { describe, expect, it } from 'vitest';

import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import {
  buildLargeSdkJson,
  buildPetstoreSdkJson,
} from '../test-support/docs-sdk-json.spec-support.js';

describe('buildReferenceRoutes', () => {
  const routes = buildReferenceRoutes(buildPetstoreSdkJson(), '/api');
  const pathsOf = (language: string): string[] =>
    routes.filter((route) => route.language === language).map((route) => route.path);

  it('puts http pages at the base path', () => {
    expect(pathsOf('http')).toEqual([
      '/api',
      '/api/resources/pets',
      '/api/resources/pets/methods/create',
      '/api/resources/pets/methods/list',
      '/api/resources/pets/subresources/toys',
      '/api/resources/pets/subresources/toys/methods/retrieve',
      '/api/resources/store',
      '/api/resources/store/methods/inventory',
    ]);
    expect(routes.find((route) => route.path === '/api')?.slug).toBeUndefined();
  });

  it('prefixes the other languages with their key', () => {
    expect(pathsOf('python')[0]).toBe('/api/python');
    expect(pathsOf('python')).toContain('/api/python/resources/store/methods/inventory');
  });

  it('routes a subresource method', () => {
    const route = routes.find(
      (candidate) =>
        candidate.language === 'typescript' &&
        candidate.path === '/api/typescript/resources/pets/subresources/toys/methods/retrieve',
    );
    expect(route).toMatchObject({
      kind: 'method',
      slug: 'typescript/resources/pets/subresources/toys/methods/retrieve',
      resourceNames: ['pets', 'toys'],
      methodName: 'retrieve',
    });
  });

  it('has a route for every method in every language', () => {
    const methodRoutes = routes.filter((route) => route.kind === 'method');
    expect(methodRoutes).toHaveLength(4 * 3);
  });

  it('honours a custom base path', () => {
    const custom = buildReferenceRoutes(buildPetstoreSdkJson(), '/reference');
    expect(custom.at(-1)?.path).toBe('/reference/resources/store/methods/inventory');
    expect(custom.some((route) => route.path === '/reference')).toBe(true);
    expect(custom.every((route) => route.path.startsWith('/reference'))).toBe(true);
  });

  it('lists several hundred endpoints in four languages without repeating a path', () => {
    const large = buildLargeSdkJson(150, 4, ['typescript', 'python', 'go', 'http']);
    const largeRoutes = buildReferenceRoutes(large, '/api');
    expect(largeRoutes.filter((route) => route.kind === 'method')).toHaveLength(150 * 4 * 4);
    expect(new Set(largeRoutes.map((route) => route.path)).size).toBe(largeRoutes.length);
  });
});
