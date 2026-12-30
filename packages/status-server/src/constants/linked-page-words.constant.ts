import { LinkedPageState, LinkedReadFailure } from '@stainlex/status';

import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';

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
    'It says that all is well, but nothing has looked after it for ten minutes.',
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

/** The words of the team about the listed status pages (F50, hub design H3.4). None is a word of another page. */
export const linkedPageWords = {
  ...{ fetchProblems, noState, readFailures, states },
  comeBackLater: 'It asked to be read less often, so it is tried again later.',
  silentTitle: 'Listed status pages that give no state',
  silentSince: (time: string): string => `No state since ${time}.`,
  neverRead: 'It has never given a state.',
  saysSince: (time: string): string => `Its own page has said so since ${time}.`,
  andMore: (count: number): string => `And ${String(count)} more.`,
  othersTitle: 'Other listed status pages',
} as const;
