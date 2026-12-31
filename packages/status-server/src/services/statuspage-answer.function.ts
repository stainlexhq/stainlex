import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';
import { StatuspageUnreadableException } from '../exceptions/statuspage-unreadable.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { IStatuspageAnswer } from '../interfaces/i-statuspage-client-parts.js';

/**
 * Throws unless an answer is one that was asked for.
 *
 * @param path - what was asked for.
 * @param answer - the answer.
 * @throws {StatuspageUnreadableException} when its status is not 200.
 */
export function assertAnswered(path: string, { status }: IStatuspageAnswer): void {
  if (status !== 200) {
    throw new StatuspageUnreadableException(StatuspageProblem.answerUnknown, path, status);
  }
}

/** @returns whether a value is a row of a list: an object with an id. */
function isRow(value: JsonValue): value is IJsonObject & { readonly id: string } {
  return (
    typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
  );
}

/**
 * Takes an answer for a list of rows.
 *
 * @param path - what was asked for.
 * @param answer - the answer.
 * @returns the rows, each with its id.
 * @throws {StatuspageUnreadableException} when it is anything else.
 */
export function requireRows(
  path: string,
  answer: IStatuspageAnswer,
): Array<IJsonObject & { readonly id: string }> {
  assertAnswered(path, answer);
  const { document, status } = answer;
  if (!Array.isArray(document) || !document.every(isRow)) {
    throw new StatuspageUnreadableException(StatuspageProblem.answerUnknown, path, status);
  }
  return document;
}
