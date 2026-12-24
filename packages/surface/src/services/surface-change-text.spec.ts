import { describe, expect, it } from 'vitest';

import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { describeFlagFlips, describeSurfaceChange } from './surface-change-text.js';

/**
 * Builds a property symbol.
 *
 * @param typeText - its type text.
 * @param flags - the optional and nullable flags.
 * @returns the symbol.
 */
function property(
  typeText: string,
  flags: Partial<Pick<ISurfaceSymbol, 'isOptional' | 'isNullable'>> = {},
): ISurfaceSymbol {
  return {
    path: 'Pet#owner',
    kind: SurfaceSymbolKind.property,
    typeText,
    isOptional: false,
    isNullable: false,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
    ...flags,
  };
}

/**
 * Builds a `changed` change.
 *
 * @param base - the base symbol.
 * @param head - the head symbol.
 * @returns the change.
 */
function changed(base: ISurfaceSymbol, head: ISurfaceSymbol): ISurfaceChange {
  return { kind: SurfaceChangeKind.changed, path: head.path, renamedFrom: null, base, head };
}

describe('describeSurfaceChange (F41, M18 task 1361)', () => {
  it('names optional to required when the type text is the same (SC 10i, Owner to Owner)', () => {
    const text = describeSurfaceChange(
      changed(property('Owner', { isOptional: true }), property('Owner')),
    );
    expect(text).toBe('Pet#owner changed from Owner to Owner (optional → required)');
  });

  it('names optional to required for a parameter-like int (SC 10d, int to int)', () => {
    const text = describeSurfaceChange(
      changed(property('int', { isOptional: true }), property('int')),
    );
    expect(text).toBe('Pet#owner changed from int to int (optional → required)');
  });

  it('names required to optional, and nullable added', () => {
    const text = describeSurfaceChange(
      changed(property('str'), property('str', { isOptional: true, isNullable: true })),
    );
    expect(text).toBe('Pet#owner changed from str to str (required → optional; nullable added)');
  });

  it('leaves a type-only change without a flip clause', () => {
    expect(describeSurfaceChange(changed(property('int'), property('str')))).toBe(
      'Pet#owner changed from int to str',
    );
  });

  it('names nullable removed and reports no flips for equal flags', () => {
    expect(describeFlagFlips(property('a', { isNullable: true }), property('a'))).toEqual([
      'nullable removed',
    ]);
    expect(describeFlagFlips(property('a'), property('a'))).toEqual([]);
  });
});
