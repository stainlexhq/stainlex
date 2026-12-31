import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportFacts, IImportPeopleRow } from '../interfaces/i-import-facts.js';
import type { INamedThings } from '../interfaces/i-import-report.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';

/** @returns how many things there are, with the names of the first. */
export function toNamedThings(names: readonly string[]): INamedThings {
  return { count: names.length, names: names.slice(0, importRules.namedAtMost) };
}

/** @returns how many people of some rows there are. */
function sumPeople(
  { people }: IImportFacts,
  isWanted: (row: IImportPeopleRow) => boolean,
  toCount: (row: IImportPeopleRow) => number = ({ count }): number => count,
): number {
  return people.filter(isWanted).reduce((sum, row) => sum + toCount(row), 0);
}

/** @returns how many have left, whatever they were told by. */
export function countPeopleWhoLeft(facts: IImportFacts): number {
  return sumPeople(facts, ({ kind }) => kind === ImportItemKind.unsubscribed);
}

/** @returns whether a row is of people who still get news, in another way than by email. */
function isOtherChannel({ kind, mode }: IImportPeopleRow): boolean {
  return kind !== ImportItemKind.unsubscribed && mode !== 'email';
}

/** @returns how many people of a row can be told from here one day: of a Slack channel only a masked name can be read. */
function countHeld({ count, endpointCount, mode }: IImportPeopleRow): number {
  if (mode === 'sms' || mode === 'webhook') return count;
  return mode === 'teams' ? endpointCount : 0;
}

/** @returns how many people must subscribe again, since their address cannot be read. */
export function countLostPeople(facts: IImportFacts): number {
  return sumPeople(facts, isOtherChannel, (row) => row.count - countHeld(row));
}

/** @returns whether only some people may read a page. */
export function isPrivatePage({
  ip_restrictions: addresses,
  viewers_must_be_team_members: isForTeam,
}: IStagedPage): boolean {
  return isForTeam || (addresses ?? '').trim() !== '';
}
