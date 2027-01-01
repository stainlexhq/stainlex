import type { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportListProgress } from '../interfaces/i-import-item.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { ISourceAnswer } from '../interfaces/i-source-api-client-parts.js';

/**
 * Throws unless an answer is one that was asked for.
 *
 * @param source - the service that was asked.
 * @param path - what was asked for.
 * @param answer - the answer.
 * @throws {SourceUnreadableException} when its status is not 200.
 */
export function assertAnswered(
  source: ImportSource,
  path: string,
  { status }: ISourceAnswer,
): void {
  if (status !== 200) {
    throw new SourceUnreadableException(source, SourceProblem.answerUnknown, path, status);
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
 * @param source - the service that was asked.
 * @param path - what was asked for.
 * @param answer - the answer.
 * @returns the rows, each with its id.
 * @throws {SourceUnreadableException} when it is anything else.
 */
export function requireRows(
  source: ImportSource,
  path: string,
  answer: ISourceAnswer,
): Array<IJsonObject & { readonly id: string }> {
  assertAnswered(source, path, answer);
  const { document, status } = answer;
  if (!Array.isArray(document) || !document.every(isRow)) {
    throw new SourceUnreadableException(source, SourceProblem.answerUnknown, path, status);
  }
  return document;
}

/**
 * Says what a list has to keep of a page, so that a reading that goes on after a stop sees whether the next one is the same.
 *
 * @param answer - the page.
 * @returns the field; nothing for an empty page.
 */
export function toLastIds({ lastIds }: ISourceAnswer): Pick<IImportListProgress, 'lastIds'> {
  return lastIds === undefined ? {} : { lastIds };
}
