import type { IUnwritableShape } from '../interfaces/i-unwritable-shape.js';
import type { IUnwritableShapeOrigin } from '../interfaces/i-unwritable-shape-origin.js';
import type { IUnwritableShapeRow } from '../interfaces/i-unwritable-shape-row.js';

/**
 * Builds one refused shape from its registry row: the one builder every target's refusals go
 * through (design v1 §6.2, task 1312), so the kind, the owner and the user phrase of a refusal
 * are always its row's.
 *
 * @param row - the refusal registry row.
 * @param origin - where the shape comes from: its description, location and, when it belongs to
 *   one member, that member.
 * @returns the shape; its user phrase is the row's, followed by the origin's `userDetail` as code,
 *   in parentheses, when it names one.
 */
export const toRowShape = (
  row: IUnwritableShapeRow,
  origin: IUnwritableShapeOrigin,
): IUnwritableShape => {
  const { description, specPointer, configKeyPath, subject, userDetail } = origin;
  return {
    kind: row.kind,
    specPointer,
    configKeyPath,
    owner: row.owner,
    description,
    subject,
    userPhrase: userDetail === undefined ? row.userPhrase : `${row.userPhrase} (\`${userDetail}\`)`,
  };
};
