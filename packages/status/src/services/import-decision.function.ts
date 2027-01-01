import { ImportDecision } from '../enums/import-decision.enum.js';
import type { IImportStanding } from '../interfaces/i-import-merge.js';

/**
 * Decides what an import does with a row: **add what is missing, refresh what an import wrote and nobody has changed here since,
 * touch nothing else** (F50, design part 3 §13). Every kind of row goes by this one function.
 *
 * @param standing - what is here, what the last import wrote, and what this one brings.
 * @returns the decision.
 */
export function resolveImportDecision({
  incoming,
  isUnset,
  present,
  written,
}: IImportStanding): ImportDecision {
  if (present === incoming) {
    return written === incoming ? ImportDecision.leave : ImportDecision.note;
  }
  if (written === undefined && (present === null || isUnset === true)) return ImportDecision.add;
  if (present === null) return ImportDecision.stayAway;
  return written === present ? ImportDecision.refresh : ImportDecision.keep;
}
