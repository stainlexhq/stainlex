import { formatCount } from '../browser/format-count.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { MissingDoubt } from '../enums/missing-doubt.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import type { IMissingDoubt } from '../interfaces/i-missing-people.js';
import { countThings } from './import-report-words.constant.js';

/** Why nobody is taken out. Of a refused list the line about the key says it. */
const doubtTexts: Readonly<Record<MissingDoubt, (doubt: IMissingDoubt) => string>> = {
  [MissingDoubt.refused]: () => '',
  [MissingDoubt.unfinished]: () =>
    'The list was not read twice to its end, so nobody is taken out. Read the account again.',
  [MissingDoubt.empty]: ({ broughtCount }) =>
    `Instatus gave an empty list, and ${countThings(broughtCount, 'person', 'people')} here came from it. Nobody is taken out. Look at the subscribers there, then import again.`,
  [MissingDoubt.otherPage]: () =>
    'The people who are here came from another page at Instatus, so nobody can tell from this one who has left. Nobody is taken out.',
  [MissingDoubt.tooMany]: ({ broughtCount, missingCount }) =>
    `${formatCount(missingCount)} of the ${formatCount(broughtCount)} people who came from Instatus are not in its list any more. That is more than can be believed, so nobody is taken out. Look at the subscribers there. Whoever really left can be deleted here under Subscribers.`,
};

/** @returns whether the key may not read who is subscribed. */
export function isPeopleRefused({ refusedLists }: IImportFacts): boolean {
  return refusedLists.includes(ImportItemKind.activeSubscriber);
}

/** What the report says of the people of Instatus (F50, the import from Instatus §5). One of the same subject goes before the usual one. */
export const instatusPeopleRules: ReadonlyArray<readonly [ImportOutcome, IImportReportRule]> = [
  [
    ImportOutcome.carried,
    {
      subject: ImportSubject.peopleWhoLeft,
      count: ({ arrivals }) => arrivals.takenOutCount,
      title: (count) => countThings(count, 'person who left', 'people who left'),
      text: () =>
        'They came with an earlier import and are not in the list at Instatus any more. They are taken out here, and only a code made from each address is kept, so that nobody writes to them again.',
      doneText: () =>
        'They came with an earlier import and are not in the list at Instatus any more. Only a code made from each address is kept, so that nobody writes to them again.',
    },
  ],
  [
    ImportOutcome.left,
    {
      subject: ImportSubject.refusedSubscribers,
      count: (facts) => (isPeopleRefused(facts) ? 1 : 0),
      title: () => 'Your subscribers stay at Instatus',
      text: () =>
        'This key may not read them. Make a key with the role Member there and import again; what is already here stays.',
    },
  ],
  [
    ImportOutcome.left,
    {
      subject: ImportSubject.keptLeavers,
      count: ({ arrivals: { doubt } }) =>
        doubt === null || doubt.reason === MissingDoubt.refused ? 0 : 1,
      title: () => 'People who left Instatus',
      text: ({ arrivals: { doubt } }) => (doubt === null ? '' : doubtTexts[doubt.reason](doubt)),
    },
  ],
];

/** The lines about people: without a list none of them is true, not even that there are none. */
export const peopleSubjects: ReadonlySet<ImportSubject> = new Set([
  ...[ImportSubject.emailSubscribers, ImportSubject.refreshedSubscribers],
  ...[ImportSubject.refusedAddresses, ImportSubject.peopleWhoLeft, ImportSubject.heldSubscribers],
  ...[ImportSubject.unreadSubscribers, ImportSubject.subscribeAgain],
  ...[ImportSubject.peopleWhoLeftHere, ImportSubject.peopleAskedBefore],
  ...[ImportSubject.knownSubscribers, ImportSubject.goneChoices, ImportSubject.keptLeavers],
  ...[ImportSubject.unusableAddresses, ImportSubject.unconfirmedSubscribers],
]);
