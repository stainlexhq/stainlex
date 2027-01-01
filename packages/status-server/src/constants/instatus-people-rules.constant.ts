import { formatCount } from '../browser/format-count.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { MissingDoubt } from '../enums/missing-doubt.enum.js';
import { PeopleGap } from '../enums/people-gap.enum.js';
import type { IImportObstacle, IImportReportRule } from '../interfaces/i-import-report.js';
import type { IMissingDoubt } from '../interfaces/i-missing-people.js';
import { countThings } from './import-report-words.constant.js';

/** Why nobody is taken out. Of a list that was not read the line about that says it. */
const doubtTexts: Readonly<Record<MissingDoubt, (doubt: IMissingDoubt) => string>> = {
  [MissingDoubt.refused]: () => '',
  [MissingDoubt.unfinished]: () =>
    'The list was not read twice to its end, so nobody is taken out. Read the account again.',
  [MissingDoubt.empty]: ({ broughtCount }) =>
    `Instatus gave an empty list, and ${countThings(broughtCount, 'person', 'people')} here came from it. Nobody is taken out. Look at the subscribers there, then import again.`,
  [MissingDoubt.otherPage]: () =>
    'The people who are here came from another page at Instatus, so nobody can tell from this one who has left. Nobody is taken out.',
  [MissingDoubt.unsteady]: ({ broughtCount, missingCount }) =>
    `The list at Instatus changed while it was read, so nobody can tell whether ${formatCount(missingCount)} of the ${formatCount(broughtCount)} people who came from there have left. Nobody is taken out. Import again at a quiet time.`,
  [MissingDoubt.tooMany]: ({ broughtCount, missingCount }) =>
    `${formatCount(missingCount)} of the ${formatCount(broughtCount)} people who came from Instatus are not in its list any more. That is more than can be believed, so nobody is taken out. Look at the subscribers there. Whoever really left can be deleted here under Subscribers.`,
};

/** Why the people stay there, and what to do. */
const gapTexts: Readonly<Record<PeopleGap, string>> = {
  [PeopleGap.refused]:
    'This key may not read them. Make a key with the role Member there and import again; what is already here stays.',
  [PeopleGap.failing]:
    'Instatus failed again and again when it was asked for them, so import again later; what is already here stays.',
  [PeopleGap.unexpected]:
    'Their list is not as this release expects it, so please report that at github.com/stainlexhq/stainlex/issues, and until then import the people from a CSV file with "stainlex status subscribers import"; what is already here stays.',
};

/** What is said when the people stay there. */
const gapTitle = 'Your subscribers stay at Instatus';

/** @returns what is said while the account is still read: the same as in the report. */
export function describePeopleGap(gap: PeopleGap): IImportObstacle {
  return { title: `${gapTitle}.`, text: gapTexts[gap] };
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
        'Their addresses came with an earlier import and are not in the list at Instatus any more. They are taken out here, and only a code made from each address is kept, so that nobody writes to them again.',
      doneText: () =>
        'Their addresses came with an earlier import and are not in the list at Instatus any more. Only a code made from each address is kept, so that nobody writes to them again.',
    },
  ],
  [
    ImportOutcome.left,
    {
      subject: ImportSubject.refusedSubscribers,
      count: ({ peopleGap }) => (peopleGap === null ? 0 : 1),
      title: () => gapTitle,
      text: ({ peopleGap }) => (peopleGap === null ? '' : gapTexts[peopleGap]),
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
