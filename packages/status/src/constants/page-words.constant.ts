import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IStatusWords } from '../interfaces/i-status-words.js';
import { signUpWords } from './sign-up-words.constant.js';

/** @returns a count with its noun, such as `2 days`. */
function count(number: number, one: string, more: string): string {
  return `${number} ${number === 1 ? one : more}`;
}

/** What each status of a component is called: by itself, and inside a sentence. */
const statuses: Record<ComponentStatus, IStatusWords> = {
  [ComponentStatus.operational]: { label: 'Operational', inSentence: 'operational' },
  [ComponentStatus.underMaintenance]: {
    label: 'Under maintenance',
    inSentence: 'under maintenance',
  },
  [ComponentStatus.degradedPerformance]: {
    label: 'Degraded performance',
    inSentence: 'degraded performance',
  },
  [ComponentStatus.partialOutage]: { label: 'Partial outage', inSentence: 'partial outage' },
  [ComponentStatus.majorOutage]: { label: 'Major outage', inSentence: 'major outage' },
};

/** What each state of an incident or a downtime is called. */
const eventStates: Record<PublicEventState, string> = {
  [PublicEventState.investigating]: 'Investigating',
  [PublicEventState.identified]: 'Identified',
  [PublicEventState.monitoring]: 'Monitoring',
  [PublicEventState.resolved]: 'Resolved',
  [PublicEventState.scheduled]: 'Scheduled',
  [PublicEventState.inProgress]: 'In progress',
  [PublicEventState.verifying]: 'Verifying',
  [PublicEventState.completed]: 'Completed',
  [PublicEventState.cancelled]: 'Cancelled',
};

/** What each impact of an incident is called. */
const impacts: Record<IncidentImpact, string> = {
  [IncidentImpact.none]: 'None',
  [IncidentImpact.minor]: 'Minor',
  [IncidentImpact.major]: 'Major',
  [IncidentImpact.critical]: 'Critical',
  [IncidentImpact.maintenance]: 'Maintenance',
};

/**
 * Every fixed word of the public page (F50, design part 3 §11, look guide §5 and §9), so that another language is another
 * table. A sentence whose words depend on a number or a name is a function.
 */
export const pageWords = {
  /** The language of the words, and of the names of days and months. */
  language: 'en',
  statuses,
  eventStates,
  impacts,

  shell: {
    skipLink: 'Skip to content',
    navigation: 'Page',
    now: 'Now',
    history: 'History',
    uptime: 'Uptime',
    getUpdates: 'Get updates',
    pageName: (name: string): string => `${name} status`,
    pageUpdated: 'Page updated.',
    outOfDate: 'This page may be out of date.',
    lastConfirmed: 'Last confirmed',
    updatedByHand: 'Updated by hand at',
    updatesPaused: 'Automatic updates are paused.',
    lastChanged: (time: string): string =>
      `Last changed ${time}. That is when the text last changed, not when it was last checked.`,
    timeZone: (place: string, zone: string): string =>
      place === zone ? `Times are ${zone}.` : `Times are ${place} time (${zone}).`,
    poweredBy: 'Powered by stainlex',
  },

  headline: {
    allSystems: 'All systems ',
    operational: 'operational',
    affected: 'affected',
    isInState: (name: string): string => `${name}: `,
    twoAre: (name: string): string => `${name} and one more component are `,
    severalAre: (name: string, others: number): string =>
      `${name} and ${others} more components are `,
    allAre: (parts: number): string => `All ${parts} components are `,
    plannedMaintenance: 'Planned maintenance',
    plannedFor: (name: string): string => `: ${name}`,
    plannedForTwo: (name: string): string => `: ${name} and one more component`,
    plannedForSeveral: (name: string, others: number): string =>
      `: ${name} and ${others} more components`,
    allWorking: (parts: number, name: string): string =>
      parts === 1 ? `${name} is working.` : `All ${parts} components of ${name} are working.`,
    allPartsWorking: (parts: number): string =>
      parts === 1 ? 'The only component is working.' : `All ${parts} components are working.`,
    othersWorking: (parts: number): string =>
      parts === 1
        ? 'The other component is working.'
        : `The other ${parts} components are working.`,
    andMore: (parts: number): string => `, and ${parts} more`,
    workUntil: (time: string): string => `Planned work until ${time}.`,
    started: 'Started',
    lastUpdate: 'Last update',
    impact: 'Impact',
    ends: 'Ends',
    lastTrouble: 'Last trouble',
    nextMaintenance: 'Next maintenance',
  },

  events: {
    edited: 'edited',
    windowNow: 'Planned window now',
    window: (start: string, end: string): string => `${start} to ${end}`,
    plannedMaintenance: 'Planned maintenance',
    maintenanceBegun: 'The maintenance has begun.',
    maintenanceChecked: 'The work is done, and we are checking it.',
    maintenanceFinished: 'The maintenance is finished.',
    /** Said when nobody saw whether the work kept to its plan. */
    maintenanceStartPassed: 'The planned start of this maintenance has passed.',
    maintenanceTimeOver: 'The planned time for this maintenance is over.',
    maintenanceCancelled: 'This maintenance was cancelled.',
    nothingPlanned: 'Nothing is planned.',
    nothingSoon: 'Nothing in the next 7 days. Later:',
    later: 'Later:',
    pastDays: 'Past 14 days',
    fullHistory: 'Full history',
    nothingElse: 'Nothing else happened in these 14 days.',
    nothingHappened: 'Nothing happened in these 14 days.',
    /** What `/api/v2` says of a cancelled maintenance, for which Statuspage has no state. */
    wasCancelled: 'This maintenance was cancelled.',
  },

  /** What an update of an incident says, by its state, when a script sends the state without a text. */
  usualUpdates: {
    investigating: 'We are looking into this.',
    identified: 'We know what is wrong.',
    monitoring: 'It is fixed, and we are watching it.',
    resolved: 'This is resolved.',
  },

  /** One event's own page. */
  event: {
    ended: 'Ended',
    affectedParts: 'Affected components',
    updates: 'Updates',
    noUpdates: 'There is no update yet.',
    postmortem: 'Postmortem',
    published: (day: string): string => `Published ${day}`,
  },

  history: {
    title: 'History',
    whatHappened: 'Incidents and maintenance',
    months: (first: string, last: string): string =>
      first === last
        ? `Incidents and maintenance in ${last}.`
        : `Incidents and maintenance from ${first} to ${last}.`,
    onlyMonth: (month: string): string => `Only ${month}`,
    nothingIn: (month: string): string => `Nothing happened in ${month}.`,
    nothingYetIn: (month: string): string => `Nothing has happened in ${month} so far.`,
    otherMonths: 'Other months',
    older: (month: string): string => `Older: ${month}`,
    newer: (month: string): string => `Newer: ${month}`,
  },

  uptimeByMonth: {
    title: 'Uptime by month',
    wholeDays: (first: string, last: string): string =>
      `Whole days from ${first} to ${last}. Today counts once it is over.`,
    noInformation: 'no information',
    howItCounts:
      'A major outage counts in full, a partial outage at 30%. Degraded performance and maintenance do not count. A dash means no information.',
    notShown: 'This page does not show uptime.',
  },

  notFound: {
    title: 'There is no page at this address',
    lede: 'The address may be mistyped, or what was here is gone.',
    pages: 'Look here instead',
    now: 'What works now',
    history: 'What happened before',
    uptime: 'Uptime by month',
  },

  parts: {
    title: 'Components',
    uptimeTitle: 'Uptime, last 90 days',
    today: 'Today',
    noTrouble: 'No trouble',
    noInformation: 'No information',
    daysInWords: 'Days with trouble, in words',
    barsWithTrouble: (name: string, days: number): string =>
      `${name}: ${count(days, 'day', 'days')} with trouble in the last 90 days.`,
    barsWithoutTrouble: (name: string): string => `${name}: no trouble in the last 90 days.`,
    barsUnknown: (name: string): string => `${name}: no information about the last 90 days.`,
    unknownBefore: (day: string): string => ` No information before ${day}.`,
    unknownDays: (days: number): string => ` No information about ${count(days, 'day', 'days')}.`,
    partOnDay: (name: string, status: string): string => `${name}, ${status}`,
    before: (day: string): string => `Before ${day}`,
    lastDays: 'Last 90 days',
    noInformationAbout: (names: string): string => `no information about ${names}`,
    andMore: (parts: number): string => ` and ${parts} more`,
  },

  feeds: {
    rss: 'RSS feed',
    atom: 'Atom feed',
    json: 'JSON for programs',
  },

  signUp: signUpWords,
};
