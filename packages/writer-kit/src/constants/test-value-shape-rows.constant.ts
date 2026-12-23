import { ShapeEvidence } from '../enums/shape-evidence.enum.js';
import { UnwritableShapeKind } from '../enums/unwritable-shape-kind.enum.js';
import type { IUnwritableShapeRow } from '../interfaces/i-unwritable-shape-row.js';

/**
 * The feature that owns the shapes the test-value deriver records: `unsatisfiableComposition` and
 * `testValue`, a composition or a value no test can send (F35's phase 2 items, OD-62). Declared once,
 * so each target's owner table reads it.
 */
export const testValueShapeOwner = 'F35 (phase 2)';

/**
 * The refusal registry rows of the shapes the test-value deriver records, shared by every target
 * (task 1312). A spec no test value satisfies is the spec's own contradiction, so no Stainless SDK
 * shows a form for it.
 */
export const testValueShapeRows = {
  unsatisfiableComposition: {
    kind: UnwritableShapeKind.unsatisfiableComposition,
    userPhrase: 'an allOf asks for values no one test value satisfies',
    reason: 'a composition no test value satisfies',
    owner: testValueShapeOwner,
    evidence: ShapeEvidence.notApplicable,
  },
  testValue: {
    kind: UnwritableShapeKind.testValue,
    userPhrase: 'the spec allows no test value for a field',
    reason: 'a value no test value satisfies',
    owner: testValueShapeOwner,
    evidence: ShapeEvidence.notApplicable,
  },
} satisfies Readonly<Record<string, IUnwritableShapeRow>>;
