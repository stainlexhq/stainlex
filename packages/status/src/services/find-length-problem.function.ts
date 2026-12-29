import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ICustomTextProblem } from '../interfaces/i-custom-text-problem.js';

/**
 * Finds out whether a text of the team's own is too long.
 *
 * @param text - the text.
 * @param mostBytes - how long it may be.
 * @returns the problem, about the KB there may be; `null` when there is none.
 */
export function findLengthProblem(text: string, mostBytes: number): ICustomTextProblem | null {
  return new TextEncoder().encode(text).length > mostBytes
    ? { fault: CustomTextFault.tooLong, subject: String(mostBytes / 1024), line: 1, column: 1 }
    : null;
}
