import { UnwritableShapeKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { typeScriptRefusalRows } from './typescript-refusal-rows.constant.js';
import { toUnwritableShape } from './unwritable-shape-owners.constant.js';

/** The owner of every kind, read through `toUnwritableShape` as a finding carries it. */
const ownerByKind = Object.values(UnwritableShapeKind).map((kind) => ({
  kind,
  owner: toUnwritableShape(kind, null, kind).owner,
}));

/**
 * One or more feature pages and the later milestone or phase that writes the shape, for example
 * `F21 (phase 2)`, `F14, F15 (M3)`, `F22 (M5)` or `F37 (phase 2)`: M3 onward, phase 2's milestones included.
 */
const laterOwner = /^F\d+(, F\d+)* \((M[3-9]|phase \d)\)$/;

describe('toUnwritableShape owners (ruling R29)', () => {
  it('names feature pages and a milestone after M1b for every kind', () => {
    expect(ownerByKind.length).toBeGreaterThan(0);
    expect(ownerByKind.filter(({ owner }) => !laterOwner.test(owner))).toEqual([]);
  });

  it('names no owner in M1b, which is closed (task 48)', () => {
    expect(ownerByKind.filter(({ owner }) => owner.includes('(M1b)'))).toEqual([]);
  });

  it('names no owner in M2, which closes with M2c (task 116)', () => {
    expect(ownerByKind.filter(({ owner }) => owner.includes('(M2)'))).toEqual([]);
  });

  it.each([
    [UnwritableShapeKind.httpMethod, 'F21 (phase 2)'],
    [UnwritableShapeKind.unsafeLocalName, 'F21 (phase 2)'],
    [UnwritableShapeKind.intersection, 'F21 (phase 2)'],
    [UnwritableShapeKind.aliasCycle, 'F21 (phase 2)'],
    [UnwritableShapeKind.hiddenModel, 'F21 (phase 2)'],
    [UnwritableShapeKind.excludedModelUsed, 'F21 (phase 2)'],
    [UnwritableShapeKind.filePathCollision, 'F21 (phase 2)'],
    [UnwritableShapeKind.clientMemberCollision, 'F21 (phase 2)'],
    [UnwritableShapeKind.nestingDepth, 'F21 (phase 2)'],
    [UnwritableShapeKind.duplicateParamsField, 'F21 (phase 2)'],
    [UnwritableShapeKind.indexSignatureConflict, 'F21 (phase 2)'],
    [UnwritableShapeKind.namingOverride, 'F7 (phase 2)'],
    [UnwritableShapeKind.fileInDeclaredModel, 'F15 (phase 2)'],
  ])('owns %s as %s (task 116, TS-4, TS-10)', (kind, owner) => {
    expect(toUnwritableShape(kind, null, 'subject').owner).toBe(owner);
  });

  it('refuses an empty union where nothing can be omitted, owner F21 (OD-72)', () => {
    expect(toUnwritableShape(UnwritableShapeKind.emptyUnion, null, 'subject').owner).toBe(
      'F21 (phase 2)',
    );
  });

  it.each([
    [UnwritableShapeKind.webSocketPathParameter, 'F14 (phase 2)'],
    [UnwritableShapeKind.webSocketEventShape, 'F14 (phase 2)'],
    [UnwritableShapeKind.webSocketTypeNameClash, 'F14 (phase 2)'],
    [UnwritableShapeKind.streamingMethodShape, 'F14 (phase 2)'],
  ])(
    'owns %s as %s, like the other refused F14 kinds (M3 tasks 232 and 240, D86, OM-6)',
    (kind, owner) => {
      expect(toUnwritableShape(kind, null, 'subject').owner).toBe(owner);
    },
  );

  it('refuses a claimed Param name for phase 2, owner F7 (TS-2, OD-58.2)', () => {
    expect(
      toUnwritableShape(UnwritableShapeKind.paramVariantTypeNameClash, null, 'claimed').owner,
    ).toBe('F7 (phase 2)');
  });

  it('builds every refusal from a registry row', () => {
    const shapes = Object.values(UnwritableShapeKind).map((kind) => ({
      row: typeScriptRefusalRows[kind],
      shape: toUnwritableShape(kind, null, `method pets.retrieve: ${kind}`),
    }));

    expect(
      shapes.filter(
        ({ row, shape }) =>
          row.kind !== shape.kind ||
          row.owner !== shape.owner ||
          row.userPhrase !== shape.userPhrase,
      ),
    ).toEqual([]);
  });

  it('keeps owners, phases and evidence refs out of every user phrase', () => {
    const internalReference = /\bF\d+\b|\bphase \d|\(M\d|@[0-9a-f]{7}|UNCONFIRMED|ON-\d+/;

    expect(
      Object.values(typeScriptRefusalRows).filter(({ userPhrase }) =>
        internalReference.test(userPhrase),
      ),
    ).toEqual([]);
  });

  it('UnwritableShapeKind has no noPackageName: a missing package_name is Config/SchemaViolation (M2-Q34)', () => {
    expect(Object.values(UnwritableShapeKind)).not.toContain('noPackageName');
  });
});
