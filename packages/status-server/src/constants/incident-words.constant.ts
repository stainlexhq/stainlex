import { IncidentState, pageWords } from '@stainlex/status';

/** @returns a count with its noun, such as `2 hours`. */
function count(number: number, noun: string): string {
  return `${number} ${noun}${number === 1 ? '' : 's'}`;
}

/** What the states of an incident are called that readers never see. */
const privateStates: Partial<Record<IncidentState, string>> = {
  [IncidentState.draft]: 'Draft',
  [IncidentState.withdrawn]: 'Withdrawn',
  [IncidentState.dismissed]: 'Dismissed',
};

const soon = 'It is on the page in about a minute.';

/** Every fixed word of the incidents' screens (F50, design appendix §D, screens 2 and 3; look guide §9). */
export const incidentWords = {
  states: { ...pageWords.eventStates, ...privateStates },
  count,
  soon,
  readersSee: 'Readers will see',
  readersSeeNow: 'Show what readers will see',
  onPage: 'On the page',
  onlyTeam: 'Only the team sees this',
  fields: {
    name: 'What is wrong?',
    parts: 'Affected parts',
    addPart: 'Add another part',
    notAffected: 'Not affected',
    state: 'State',
    message: 'Message',
    messageHint: 'Markdown works. No HTML.',
    startedOn: 'Started on, like 10 Jan 2027',
    endedOn: 'Ended on, like 10 Jan 2027',
    postedOn: 'Posted on, like 10 Jan 2027',
    at: 'At, like 22:00',
    zone: (place: string): string => `The page's time: ${place}.`,
    impact: 'Impact',
    impactWorkedOut: 'Worked out from the parts',
  },
  errors: {
    title: 'Nothing is saved yet.',
    text: 'Look at what is marked below, then press the button again.',
    nameMissing: 'Give it a name.',
    nameTooLong: 'The name is longer than 255 characters. Shorten it.',
    messageMissing: 'Write what readers should know.',
    messageTooLong: 'The text is longer than 25,000 characters. Shorten it.',
    partGone: 'A part was archived in the meantime. Look at the parts again.',
    claimAfterResolving:
      'A resolved incident says nothing about its parts any more. If one is still not well, choose another state.',
    timeToCome: 'This is still to come. Write a time that has passed.',
    startTooLate: 'It started before its first update. Write an earlier time.',
    outOfOrder: 'An update keeps its place between the ones before and after it.',
  },
  confirm: {
    title: (readBack: string): string => `We read this as ${readBack}`,
    text: 'Is that right?',
    above: 'Is the time right? Look at the question above the button.',
    publish: 'Yes, publish it',
    save: 'Yes, save it',
  },
  preview: {
    namePlaceholder: 'Your title appears here.',
    textPlaceholder: 'Your text appears here.',
    started: (time: string): string => `Started ${time}`,
  },
  report: {
    title: 'Report a problem',
    earlier: 'It started earlier, or is already over',
    isOver: 'It is already over. Add it to the history.',
    nobodyTold:
      'Nobody is told about an incident that is already over. It counts in the uptime of the parts above.',
    publish: 'Publish',
    deleted: 'This incident was deleted while you were writing.',
    deletedText: 'Nothing is published. Your text is kept below, as a new report.',
  },
  list: {
    title: 'Incidents',
    zone: (place: string): string => `Times are the page's (${place}).`,
    wrongNow: 'Wrong now',
    nothingWrong: 'Nothing is wrong',
    waiting: 'Waiting for you',
    nothingWaiting: 'Nothing is waiting.',
    past: 'Past',
    nothingPast: 'There are no past incidents.',
    older: 'Older incidents',
    openFor: (length: string): string => `Open for ${length}.`,
    lastUpdate: (time: string): string => `Last update ${time}.`,
    span: (start: string, end: string): string => `${start} to ${end}`,
    failingSince: (time: string): string => `Failing since ${time}.`,
  },
  head: {
    started: (time: string, place: string): string =>
      `Started ${time}, the page's time (${place}).`,
    impactWorkedOut: (impact: string): string => `${impact} impact, worked out from the parts.`,
    impactByHand: (impact: string): string => `${impact} impact, set by hand.`,
    change: 'Change name, start or impact',
    lasted: (length: string): string => `It lasted ${length}`,
    reopen: 'Reopen',
  },
  update: {
    title: 'Write an update',
    yours: 'Your update',
    post: 'Post update',
    postAnyway: 'Post it anyway',
    leaveMineOut: 'Leave mine out',
    keepAsItIs: 'Keep it as it is',
    edit: 'Edit',
    editOf: (time: string): string => ` the update of ${time}`,
    editTitle: (time: string): string => `Edit the update of ${time}`,
    editWill: 'Readers see that it was edited. The old text stays in the change log.',
    save: 'Save',
    saveAnyway: 'Save it anyway',
    detailsTitle: 'Change name, start or impact',
    detailsWill: 'It is on the page in about a minute. The old values stay in the change log.',
  },
  conflict: {
    postedByOthers: (names: string): string => `${names} posted an update while you were writing.`,
    changedByOthers: (names: string): string =>
      `${names} changed this incident while you were writing.`,
    postedByYou: 'You posted an update in another window.',
    changedByYou: 'You changed this incident in another window.',
    changedBySomething: 'This incident changed while you were writing.',
    mineKept: 'Yours is not posted. Your text is kept below.',
    notDone: 'Nothing was done. Look at it as it is now, then decide.',
    yourText: 'Your text',
    and: ' and ',
  },
  draft: {
    byMonitor: 'A draft from the monitor',
    byPerson: 'A draft',
    waiting: 'Waiting for you',
    preview: 'This is what readers will see',
    dismiss: 'Dismiss',
    changeText: 'Change the text',
    publish: 'Publish',
    publishWill: 'Publish puts it on the page in about a minute.',
    dismissWill: 'Dismiss keeps it off the page until the checks have passed and fail again.',
    recovered: 'It recovered before anyone published it',
    publishPast: 'Publish as a past incident',
    leaveIt: 'Leave it',
    neverOnPage: 'This was never on the page',
  },
  delete: {
    summary: 'Delete this incident',
    will: 'It leaves the page, the feeds and the history. The text stays in the change log.',
    uptimeStays: 'Its past downtime still counts in the uptime figures.',
    uptimeChanges: 'It was added after it was over, so its hours leave the uptime figures too.',
    typeName: "Type the incident's name to delete it",
    button: 'Delete incident',
    otherName: 'This is not its name. Write it as it stands at the top.',
    signInFirst:
      'This needs a sign-in from the last hour. Sign out, sign in again, then come back here.',
  },
  done: {
    published: ['Published.', soon],
    posted: ['Posted.', soon],
    resolved: ['Resolved.', soon],
    reopened: ['Reopened.', soon],
    past: ['Published.', 'It is in the history in about a minute. Nobody was told.'],
    saved: ['Saved.', soon],
    dismissed: ['Dismissed.', 'It stays off the page until the checks have passed and fail again.'],
    deleted: ['Deleted.', 'It leaves the page in about a minute.'],
  },
  log: {
    reported: 'reported this incident.',
    addedPast: 'added this past incident.',
    drafted: 'prepared this draft.',
    draftChanged: 'changed the draft.',
    published: 'published the draft.',
    publishedPast: 'published it as a past incident.',
    withdrawn: 'withdrew the draft, because the checks pass.',
    dismissed: 'dismissed the draft.',
    posted: 'posted an update.',
    resolved: 'resolved it.',
    reopened: 'reopened it.',
    corrected: 'corrected an update.',
    changed: (what: string): string => `changed ${what}.`,
    fields: { name: 'the name', startedAt: 'the start', impactOverride: 'the impact' },
    changedSomething: 'this incident',
    onDay: (day: string): string => ` (${day})`,
  },
} as const;

/** What a screen can say that the last action did, by the word in its address. */
export type IncidentDeed = keyof typeof incidentWords.done;
