import {
  type IUnwritableShapeRow,
  type ShapeEvidence,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

/** The target name the Python writer, profile and driver answer to (F22). */
export const pythonTarget = 'python';

/** What opens a comment line in a Python source file. */
export const pythonCommentMarker = '#';

/**
 * Who writes what the Python skeleton refuses: the Python writer's build-out (F22, M5). Unconfirmed
 * name.
 */
export const pythonSkeletonOwner = 'F22 (M5)';

/**
 * Who owns the Python shapes with no instance to write from: phase 4, re-checked on new evidence
 * (M5 task 416, ON-49).
 */
export const pythonPhase3Owner = 'phase 4, re-check on new evidence';

/**
 * Declares one row of the Python refusal registry (task 1312): every Python refusal is of kind
 * `notYetWritten`.
 *
 * @param reason - the internal reason, as the rule names it.
 * @param userPhrase - why it cannot be written, in the user's words.
 * @param evidence - what the pinned Stainless SDKs show of it.
 * @param owner - who writes it: the Python writer's build-out unless design §5 re-owns it.
 * @returns the row.
 */
export const toPythonRefusalRow = (
  reason: string,
  userPhrase: string,
  evidence: ShapeEvidence,
  owner: string = pythonSkeletonOwner,
): IUnwritableShapeRow => ({
  kind: UnwritableShapeKind.notYetWritten,
  userPhrase,
  reason,
  owner,
  evidence,
});

/**
 * `requires-python` when `targets.python.options.python_version_range` is unset: `>= 3.9` in all three
 * observed SDKs (`A pyproject.toml@40155da`, same in I and O; F22's update of 2026-11-10).
 */
export const defaultRequiresPython = '>= 3.9';
