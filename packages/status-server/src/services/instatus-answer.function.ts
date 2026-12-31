import { instatusApi, instatusPagesPath } from '../constants/instatus-api.constant.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { ISourceAnswer } from '../interfaces/i-source-api-client-parts.js';
import { InstatusRow } from './instatus-row.service.js';
import type { SourceApiClient } from './source-api-client.service.js';

/** The status of everything that a key may not do, and of a page or an address that does not exist (raw 20 §1). */
const refusedStatus = 403;

/** The word of a refusal for a role that may not read something. */
const roleRefused = 'role_not_allowed';

/** What a refusal means, by its word. Any other is about the key, such as an address that it may not be used from. */
const problems: ReadonlyMap<string, SourceProblem> = new Map([
  [roleRefused, SourceProblem.roleRefused],
  ['page_not_allowed', SourceProblem.pageMissing],
  ['route_not_allowed', SourceProblem.formUnknown],
]);

/** @returns a field of an object; nothing for anything else. */
function readField(value: JsonValue | undefined, name: string): JsonValue | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return (value as IJsonObject)[name];
}

/** @returns the word of a refusal; empty without one. */
function readCode({ document }: ISourceAnswer): string {
  const code = readField(readField(document, 'error'), 'code');
  return typeof code === 'string' ? code : '';
}

/** @returns whether an answer says that the role of the key may not read something. */
export function isRoleRefused(answer: ISourceAnswer): boolean {
  return answer.status === refusedStatus && readCode(answer) === roleRefused;
}

/**
 * Takes an answer of Instatus for a list.
 *
 * @param path - what was asked for.
 * @param answer - the answer.
 * @returns the rows.
 * @throws {SourceUnreadableException} when it is a refusal, or no list.
 */
export function requireInstatusRows(path: string, answer: ISourceAnswer): InstatusRow[] {
  const { document, status } = answer;
  if (status === 200) return InstatusRow.readList(document, path);
  const problem =
    status === refusedStatus
      ? (problems.get(readCode(answer)) ?? SourceProblem.keyRefused)
      : SourceProblem.formUnknown;
  throw new SourceUnreadableException(instatusApi.source, problem, path, status);
}

/**
 * Makes the path of one page of a list.
 *
 * @param path - the list.
 * @param page - which one, from 1.
 * @returns the path, below the address of the API.
 */
export function toInstatusListPath(path: string, page: number): string {
  return `${path}?per_page=${String(instatusApi.pageSize)}&page=${String(page)}`;
}

/**
 * Goes through the pages of an account. No address gives one alone.
 *
 * @param client - asks Instatus.
 * @returns the rows of each answer. An empty one is the last: a short one may not be (raw 19 §2).
 */
export async function* readInstatusPages(
  client: Pick<SourceApiClient, 'read'>,
): AsyncGenerator<InstatusRow[]> {
  for (let page = 1; ; page += 1) {
    const path = toInstatusListPath(instatusPagesPath, page);
    const rows = requireInstatusRows(path, await client.read(path));
    if (rows.length === 0) return;
    yield rows;
  }
}
