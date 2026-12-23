import { ModelWireUse } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import {
  judgeAddedSymbol,
  judgeAlternatives,
  judgeWideningFlag,
  resolveChangePosition,
} from './position-policy.js';

const { additive, breaking, neutral } = CompatibilityVerdict;

/**
 * Builds a property symbol.
 *
 * @param isOptional - whether a caller may leave it out.
 * @param position - its recorded position.
 * @returns the symbol.
 */
function buildProperty(isOptional: boolean, position: ModelWireUse | null): ISurfaceSymbol {
  return {
    path: 'Pet#owner',
    kind: SurfaceSymbolKind.property,
    typeText: 'Owner',
    isOptional,
    isNullable: false,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner: { declaration: 'pet:Pet', path: 'Pet' },
    position,
  };
}

const twoValues = new Set(['"available"', '"sold"']);
const threeValues = new Set(['"available"', '"reserved"', '"sold"']);

describe('the shared position policy (F41, design 3 §10.2)', () => {
  it('judges an added enum value additive in a request and breaking in a response or both', () => {
    expect(judgeAlternatives(twoValues, threeValues, ModelWireUse.request)).toBe(additive);
    expect(judgeAlternatives(twoValues, threeValues, ModelWireUse.response)).toBe(breaking);
    expect(judgeAlternatives(twoValues, threeValues, ModelWireUse.both)).toBe(breaking);
  });

  it('judges a removed enum value breaking in a request or both and additive in a response', () => {
    expect(judgeAlternatives(threeValues, twoValues, ModelWireUse.request)).toBe(breaking);
    expect(judgeAlternatives(threeValues, twoValues, ModelWireUse.response)).toBe(additive);
    expect(judgeAlternatives(threeValues, twoValues, ModelWireUse.both)).toBe(breaking);
  });

  it('judges values both added and removed, or a type with no values, breaking anywhere', () => {
    const other = new Set(['"available"', '"lost"']);

    expect(judgeAlternatives(twoValues, other, ModelWireUse.request)).toBe(breaking);
    expect(judgeAlternatives(new Set(), twoValues, ModelWireUse.request)).toBe(breaking);
    expect(judgeAlternatives(twoValues, new Set(twoValues), ModelWireUse.both)).toBe(neutral);
  });

  it('judges a newly nullable value breaking in a response and additive in a request', () => {
    expect(judgeWideningFlag(false, true, ModelWireUse.response)).toBe(breaking);
    expect(judgeWideningFlag(false, true, ModelWireUse.request)).toBe(additive);
    expect(judgeWideningFlag(true, false, ModelWireUse.response)).toBe(additive);
    expect(judgeWideningFlag(true, true, ModelWireUse.both)).toBe(neutral);
  });

  it('judges optional made required breaking in a request and additive in a response, and the reverse', () => {
    expect(judgeWideningFlag(true, false, ModelWireUse.request)).toBe(breaking);
    expect(judgeWideningFlag(true, false, ModelWireUse.response)).toBe(additive);
    expect(judgeWideningFlag(false, true, ModelWireUse.request)).toBe(additive);
    expect(judgeWideningFlag(false, true, ModelWireUse.response)).toBe(breaking);
    expect(judgeWideningFlag(false, true, ModelWireUse.both)).toBe(breaking);
  });

  it('judges a new required property breaking in a request or both and additive in a response', () => {
    expect(judgeAddedSymbol(buildProperty(false, null), ModelWireUse.request)).toBe(breaking);
    expect(judgeAddedSymbol(buildProperty(false, null), ModelWireUse.both)).toBe(breaking);
    expect(judgeAddedSymbol(buildProperty(false, null), ModelWireUse.response)).toBe(additive);
    expect(judgeAddedSymbol(buildProperty(true, null), ModelWireUse.request)).toBe(additive);
  });

  it('takes the position both sides record, both when they differ, else the one recorded', () => {
    const change = {
      kind: SurfaceChangeKind.changed,
      path: 'Pet#owner',
      renamedFrom: null,
      base: buildProperty(true, ModelWireUse.request),
      head: buildProperty(false, null),
    };

    expect(resolveChangePosition(change)).toBe(ModelWireUse.request);
    expect(
      resolveChangePosition({ ...change, head: buildProperty(false, ModelWireUse.request) }),
    ).toBe(ModelWireUse.request);
    expect(
      resolveChangePosition({ ...change, head: buildProperty(false, ModelWireUse.response) }),
    ).toBe(ModelWireUse.both);
    expect(resolveChangePosition({ ...change, base: null, head: null })).toBe(ModelWireUse.both);
  });
});
