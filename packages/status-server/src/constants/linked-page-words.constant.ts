import { linkedPageLimits, LinkedPageState, LinkedReadFailure } from '@stainlex/status';

import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { linkedPageReading } from './linked-page-reading.constant.js';

/** One sentence for three problems: which it was would tell what names there are inside the server's own network. */
const noAnswer = 'There was no answer from this address.';

/** What an answer without a state is called, whatever came back. */
const noState = 'It answers, but gives no state that can be read.';

/** Why the guarded fetch gave no answer. */
const fetchProblems: Readonly<Record<GuardedFetchProblem, string>> = {
  [GuardedFetchProblem.addressNotAllowed]: 'It leads on to an address that is not read.',
  [GuardedFetchProblem.nameUnknown]: noAnswer,
  [GuardedFetchProblem.addressNotPublic]: noAnswer,
  [GuardedFetchProblem.noAnswer]: noAnswer,
  [GuardedFetchProblem.tooManyRedirects]: 'It leads on to other addresses too many times.',
  [GuardedFetchProblem.answerTooLarge]: 'Its answer is too large.',
  [GuardedFetchProblem.timedOut]: 'It did not answer in time.',
};

/** Why an answer is no state. */
const readFailures: Readonly<Record<LinkedReadFailure, string>> = {
  [LinkedReadFailure.notJson]: noState,
  [LinkedReadFailure.indicatorMissing]: noState,
  [LinkedReadFailure.indicatorUnknown]: noState,
  [LinkedReadFailure.listUnreadable]: noState,
  [LinkedReadFailure.isHub]: 'It only lists other status pages, so it has no state of its own.',
  [LinkedReadFailure.liveFileOld]:
    'It says that all is well, but not that anybody still looks after it.',
};

/** What each state is called (F50, hub design H4.3). */
const states: Readonly<Record<LinkedPageState, string>> = {
  [LinkedPageState.operational]: 'Operational',
  [LinkedPageState.openIncident]: 'Open incident',
  [LinkedPageState.degraded]: 'Degraded performance',
  [LinkedPageState.partialOutage]: 'Partial outage',
  [LinkedPageState.majorOutage]: 'Major outage',
  [LinkedPageState.underMaintenance]: 'Under maintenance',
  [LinkedPageState.unknown]: 'No information',
};

/** @returns a count of status pages, such as `1 status page`. */
function countPages(count: number): string {
  return `${String(count)} ${count === 1 ? 'status page' : 'status pages'}`;
}

/** The screen with the list (F50, hub design H3.4 and H7). */
const list = {
  title: 'Status hub',
  count: countPages,
  explanation:
    'List your products here, or the services you depend on. We read each status page once a minute and repeat what it says. After five minutes without an answer readers see "No information".',
  empty: 'No status page is on the list yet.',
  onPage: 'On the page',
  withoutGroup: 'Without a group',
  linkOnly: 'Link only',
  since: (time: string): string => `Since ${time}.`,
  notReadYet: 'It has not been read yet.',
  changeOrder: 'Change the order',
  rename: 'Rename',
  renameTitle: (groupName: string): string => `Rename ${groupName}`,
  renameLabel: 'Name of the group',
  renameHint: 'If another group is called that, the two become one.',
  add: 'Add status pages',
  addresses: 'Addresses, one on each line',
  addressExample: 'status.example.com',
  addressesHint: 'Paste the address of any status page. We find its name and its state.',
  lookUpWill: 'Nothing is on the page yet.',
  lookUp: 'Look them up',
  titleLabel: 'Title of the list',
  titleHint: 'Such as Products, Regions, or Services we depend on.',
  soon: 'It is on the page in about a minute.',
  save: 'Save',
  noAddress: 'Write at least one address.',
  tooManyAddresses: (count: number): string =>
    `These are ${String(count)} addresses. Look up ${String(linkedPageReading.lookedUpAtMost)} at a time.`,
  busy: 'Another look-up is under way. Try again in a few seconds.',
  added: 'Added.',
  addedText: (count: number): string =>
    `${countPages(count)} ${count === 1 ? 'is' : 'are'} on the page in about a minute.`,
  saved: 'Saved.',
  theList: 'the list',
  saveAgain: 'Yours is still in its field. Look at the list, then save again.',
};

/** What a look-up found, before it is added (F50, hub design H7). */
const found = {
  title: (count: number, all: number): string => `We found ${String(count)} of ${String(all)}`,
  ready: 'Ready to add',
  nothingReady: 'Without a state',
  changeable: 'Change what you like',
  leadsTo: (from: string, to: string): string => `${from} leads to ${to}`,
  name: 'Name',
  group: 'Group',
  noState: 'This page has no state that we can read. You can show it as a link, without a state.',
  linkOnly: 'Add it as a link only',
  addWill: 'They are on the page in about a minute.',
  add: (count: number): string => {
    if (count === 0) return 'Add';
    return count === 1 ? 'Add 1 page' : `Add ${String(count)} pages`;
  },
  readersSee: 'Readers will see',
  onlyThis: 'Only the name you give, the state and the link. No text of the other page.',
  notAdded: 'Nothing was added yet.',
  lookAgain: 'Look at the lines below, then press Add again.',
  nothingChosen: 'Tick a page below to add it as a link.',
  listFull: `The list holds ${String(linkedPageLimits.maximumLines)} status pages at most. Remove some, or add fewer.`,
  refusals: {
    unusable: 'This is not an address of a status page. Write it like status.example.com.',
    thisPage: 'This is this status page itself.',
    admin: 'This is the admin of this status page.',
    subscriberLinks: 'This address of ours is only for the links in emails.',
    taken: 'This status page is on the list already.',
    twice: 'This is the same status page as one above.',
  },
};

/** The screen of one status page of the list (F50, hub design H3.4). */
const one = {
  details: 'Details',
  address: 'Address',
  addressHint: 'Readers go here when they press the name.',
  groupHint: 'Choose one or write a new one. You can leave it empty.',
  logo: 'Logo',
  logoHint: 'PNG, JPEG, WebP or ICO, up to 1 MB. It is shown 24 pixels high. You can leave it out.',
  removeLogo: 'Remove the logo',
  showState: 'Show its state',
  shown: 'Shown on the page',
  notShown: 'Not shown, it is a link only',
  none: 'None',
  whatWeRead: 'What we read',
  state: 'State',
  stateSince: (state: string, time: string): string => `${state}, since ${time}`,
  lastRead: 'Last read',
  lastTry: 'Last try',
  never: 'Never',
  from: 'From',
  summaryFile: 'Its public status file',
  notRead: 'Nothing. It is a link without a state.',
  /** What readers see under the name, in the words of the public list. */
  since: (time: string): string => `Since ${time}`,
  noAnswerSince: (time: string): string => `No answer since ${time}`,
  remove: 'Remove from the page',
  removeQuestion: (name: string): string => `Remove ${name}?`,
  removeText: 'Readers no longer see it here. You can add it again later.',
  removeIt: 'Remove it',
  notRemoved: 'It is not removed. Look at it, then decide again.',
  removed: 'Removed.',
  removedText: 'The status page leaves the list in about a minute.',
};

/** The words of the team about the listed status pages (F50, hub design H3.4). None is a word of another page. */
export const linkedPageWords = {
  ...{ fetchProblems, found, list, noState, one, readFailures, states },
  comeBackLater: 'It asked to be read less often, so it is tried again later.',
  silentTitle: 'Listed status pages that give no state',
  silentSince: (time: string): string => `No state since ${time}.`,
  neverRead: 'It has never given a state.',
  saysSince: (time: string): string => `Its own page has said so since ${time}.`,
  andMore: (count: number): string => `And ${String(count)} more.`,
  othersTitle: 'Other listed status pages',
} as const;
