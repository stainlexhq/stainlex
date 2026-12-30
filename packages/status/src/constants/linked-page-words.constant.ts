import { ComponentStatus } from '../enums/component-status.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedStateWords } from '../interfaces/i-linked-state-words.js';
import { pageWords } from './page-words.constant.js';

const { statuses } = pageWords;

/** What each state of a listed page is called, and its mark (F50, hub design H4.3). */
const states: Readonly<Record<LinkedPageState, ILinkedStateWords>> = {
  [LinkedPageState.operational]: {
    ...statuses[ComponentStatus.operational],
    ...{ mark: 'ok', reported: 'no trouble' },
  },
  [LinkedPageState.openIncident]: {
    ...{ label: 'Open incident', inSentence: 'open incident' },
    ...{ mark: 'degraded', reported: 'an open incident' },
  },
  [LinkedPageState.degraded]: {
    ...statuses[ComponentStatus.degradedPerformance],
    ...{ mark: 'degraded', reported: 'degraded performance' },
  },
  [LinkedPageState.partialOutage]: {
    ...statuses[ComponentStatus.partialOutage],
    ...{ mark: 'partial', reported: 'a partial outage' },
  },
  [LinkedPageState.majorOutage]: {
    ...statuses[ComponentStatus.majorOutage],
    ...{ mark: 'major', reported: 'a major outage' },
  },
  [LinkedPageState.underMaintenance]: {
    ...statuses[ComponentStatus.underMaintenance],
    ...{ mark: 'maintenance', reported: 'planned maintenance' },
  },
  [LinkedPageState.unknown]: {
    ...{ label: 'No information', inSentence: 'no information' },
    ...{ mark: 'unknown', reported: 'nothing' },
  },
};

/** What a reader can still do when a page has no state to show. */
const openOne = 'Open one to see how it is.';

/**
 * The words of the list of other status pages, and of the headline of a hub (F50, hub design H5 and H6). A part of the
 * words of the public page, like `pageWords`.
 */
export const linkedPageWords = {
  states,

  list: {
    title: 'Status pages',
    readEachMinute: 'Read from each page once a minute',
    notReadSince: (time: string): string => `Not read since ${time}`,
    notReadYet: 'Not read yet',
    repeats: 'Each line repeats what that page says about itself.',
    linkOnly: 'Status only on its own page',
    since: (time: string): string => `Since ${time}`,
    plannedWork: 'Planned work',
    noAnswerSince: (time: string): string => `No answer since ${time}`,
    noAnswerYet: 'No answer yet',
    before: (state: string): string => `. Before that: ${state}`,
    allOperational: 'All operational',
    someOperational: (pages: number): string => `${pages} operational`,
    affected: (pages: number, all: number): string => `${pages} of ${all} affected`,
    underMaintenance: (pages: number, all: number): string =>
      `${pages} of ${all} under maintenance`,
    withoutAnswer: (pages: number, all: number): string =>
      `No information about ${pages} of ${all}`,
  },

  headline: {
    severalAre: (name: string, others: number): string =>
      `${name} and ${others === 1 ? 'one' : others} more are `,
    since: 'Since',
    someOf: (pages: number, all: number): string => `${pages} of ${all} `,
    noInformation: ['No ', 'current information'],
    plannedForSeveral: (name: string, others: number): string =>
      `: ${name} and ${others === 1 ? 'one' : others} more`,
    pagesOf: (name: string): string => `Status pages of ${name}`,
    doesNotAnswer: ' does not answer.',
    hasNotAnsweredSince: (time: string): string => ` has not answered since ${time}.`,
    severalDoNotAnswer: (others: number): string =>
      ` and ${others === 1 ? 'one' : others} more do not answer.`,
    openOne,
    noneReadSince: (time: string): string =>
      `No status page below has been read since ${time}. ${openOne}`,
    noneReadYet: `No status page below has been read yet. ${openOne}`,
    noOwnState: 'This page has no state of its own.',
    /**
     * @param pages - how many are well.
     * @param isEveryLine - whether they are all lines of the list. "All" is not said beside a link nobody reads.
     */
    allReport: (pages: number, isEveryLine: boolean): string => {
      if (pages === 1)
        return `${isEveryLine ? 'The' : 'One'} status page below reports no trouble.`;
      return `${isEveryLine ? 'All ' : ''}${pages} status pages below report no trouble.`;
    },
    othersReport: (pages: number): string =>
      pages === 1 ? 'The other one reports no trouble.' : `The other ${pages} report no trouble.`,
    /** Said after the name of the worst one, on a page with components of its own. */
    supplierReports: (reported: string, others: number): string => {
      const more = `, and ${others === 1 ? 'one more reports' : `${others} more report`} trouble`;
      return `, a service listed below, reports ${reported}${others === 0 ? '' : more}.`;
    },
  },

  /** Under "Past 14 days" of a hub. */
  onlyThisPage: 'Only news of this page. What happened at a product is on its own page.',
  /** On the sign-up form of a hub. */
  signUpPromise:
    'You get what we announce on this page. For news of one product, open its page and sign up there. Every email has a link to leave.',
} as const;
