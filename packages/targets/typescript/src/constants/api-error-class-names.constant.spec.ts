import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  apiErrorClassNames,
  apiErrorClassNamesByStatus,
} from './api-error-class-names.constant.js';

/**
 * The runtime error file, read as text rather than imported: it imports `../internal/headers`
 * extensionless, as SDK code does, which this package's NodeNext compiler settings refuse (the
 * runtime is checked under its own Bundler settings).
 */
const runtimeErrorSource = readFileSync(
  new URL('../../runtime/src/core/error.ts', import.meta.url),
  'utf8',
);

/** An exported class declaration: its name, any type parameters, and the class it extends. */
const exportedClassPattern = /^export class (\w+)(?:<[^{]*?>)?\s+extends (\w+)/gms;

/**
 * Lists the exported classes that are `APIError` or descend from it, read from the declarations.
 *
 * @param source - the runtime `core/error.ts`.
 * @returns the class names, in declaration order.
 */
function listApiErrorClassNames(source: string): string[] {
  const parentByClass = new Map(
    [...source.matchAll(exportedClassPattern)].map((match) => [match[1] ?? '', match[2] ?? '']),
  );
  const apiErrorNames = new Set(['APIError']);
  let isGrowing = true;
  while (isGrowing) {
    const sizeBefore = apiErrorNames.size;
    for (const [className, parentName] of parentByClass) {
      if (apiErrorNames.has(parentName)) {
        apiErrorNames.add(className);
      }
    }
    isGrowing = apiErrorNames.size > sizeBefore;
  }
  return [...parentByClass.keys()].filter((className) => apiErrorNames.has(className));
}

describe('apiErrorClassNames', () => {
  it('names exactly the APIError classes the runtime error file exports', () => {
    expect([...apiErrorClassNames].sort()).toEqual(
      listApiErrorClassNames(runtimeErrorSource).sort(),
    );
  });

  it('lists each class once', () => {
    expect(new Set(apiErrorClassNames).size).toBe(apiErrorClassNames.length);
  });
});

describe('apiErrorClassNamesByStatus (M20 task 1573)', () => {
  it('names the class the runtime raises for each status', () => {
    const raised = [...runtimeErrorSource.matchAll(/case (\d{3}):\s+return new (\w+)\(/gu)].map(
      ([, status = '', name = '']) => [status, name],
    );
    const { '5XX': serverError, default: otherError, ...byStatus } = apiErrorClassNamesByStatus;
    expect(raised.length).toBeGreaterThan(5);
    expect(byStatus).toEqual(Object.fromEntries(raised));
    const [, runtimeServerError, runtimeOtherError] =
      /status >= 500 \?\s+new (\w+)\([^)]*\)\s+: new (\w+)\(/u.exec(runtimeErrorSource) ?? [];
    expect([serverError, otherError]).toEqual([runtimeServerError, runtimeOtherError]);
  });
});
