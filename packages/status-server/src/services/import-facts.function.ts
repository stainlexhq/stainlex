import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportFacts, IImportPeopleRow } from '../interfaces/i-import-facts.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';

/** @returns how many people of some rows there are. */
function sumPeople(
  { people }: IImportFacts,
  isWanted: (row: IImportPeopleRow) => boolean,
  toCount: (row: IImportPeopleRow) => number = ({ count }): number => count,
): number {
  return people.filter(isWanted).reduce((sum, row) => sum + toCount(row), 0);
}

/** @returns how many people of one list are told by email. */
export function countMailPeople(facts: IImportFacts, kind: ImportItemKind): number {
  return sumPeople(facts, (row) => row.kind === kind && row.mode === 'email');
}

/** @returns how many have left, whatever they were told by. */
export function countPeopleWhoLeft(facts: IImportFacts): number {
  return sumPeople(facts, ({ kind }) => kind === ImportItemKind.unsubscribed);
}

/**
 * Counts who gets email today and came before Statuspage asked everybody. Whoever is told in another way is held until that
 * channel ships, so nothing is asked about them now.
 *
 * @param facts - what was read.
 * @returns how many.
 */
export function countOldSubscribers(facts: IImportFacts): number {
  return sumPeople(
    facts,
    ({ kind, mode }) => kind === ImportItemKind.activeSubscriber && mode === 'email',
    ({ oldCount }) => oldCount,
  );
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

/** @returns how many people wait for the release with their channel. */
export function countHeldPeople(facts: IImportFacts): number {
  return sumPeople(facts, isOtherChannel, countHeld);
}

/** @returns how many people must subscribe again, since their address cannot be read. */
export function countLostPeople(facts: IImportFacts): number {
  return sumPeople(facts, isOtherChannel, (row) => row.count - countHeld(row));
}

/** @returns whether only some people may read a page. */
export function isPrivatePage({
  ip_restrictions: addresses,
  viewers_must_be_team_members: isForTeam,
}: IStatuspagePage): boolean {
  return isForTeam || (addresses ?? '').trim() !== '';
}
