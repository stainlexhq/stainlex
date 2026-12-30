import { SubscriberChannel, SubscriberState } from '@stainlex/status';

/** Where a subscription stands, as the team reads it. */
const states: Readonly<Record<SubscriberState, string>> = {
  [SubscriberState.active]: 'Active',
  [SubscriberState.unconfirmed]: 'Not confirmed yet',
  [SubscriberState.quarantined]: 'Address refused',
  [SubscriberState.held]: 'Waiting for a later version',
};

/** How somebody is told. */
const channels: Readonly<Record<SubscriberChannel, string>> = {
  [SubscriberChannel.email]: 'Email',
  [SubscriberChannel.sms]: 'Text message',
  [SubscriberChannel.webhook]: 'Webhook',
  [SubscriberChannel.slack]: 'Slack',
  [SubscriberChannel.teams]: 'Microsoft Teams',
};

/** @returns a number as people read it, such as `12,000`. */
export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}

/** Every fixed word of the screen of the subscribers (F50, design appendix §D, screen 10; look guide §9). */
export const subscriberScreenWords = {
  title: 'Subscribers',
  states,
  /** Under the heading: only people whom the next status update reaches count here. */
  summary: (activeCount: number, serviceName: string): string => {
    if (activeCount === 0) return `Nobody gets status updates about ${serviceName} yet.`;
    return activeCount === 1
      ? `1 person gets status updates about ${serviceName}.`
      : `${formatCount(activeCount)} people get status updates about ${serviceName}.`;
  },
  counts: {
    title: 'People',
    /** @returns the state alone for email, and the channel before it for any other. */
    label: (channel: SubscriberChannel, state: SubscriberState): string =>
      channel === SubscriberChannel.email
        ? states[state]
        : `${channels[channel]}: ${states[state]}`,
  },
  list: {
    title: 'Newest first',
    empty:
      'Nobody has signed up yet. The form is on your status page once a test email has passed.',
    nobody: 'Nobody is here.',
    range: (first: number, last: number, total: number): string =>
      `${formatCount(first)} to ${formatCount(last)} of ${formatCount(total)}`,
    everybody: 'Show everybody',
    wholePage: 'Everything',
    components: (count: number): string =>
      count === 1 ? '1 component' : `${formatCount(count)} components`,
    since: (scope: string, day: string): string => `${scope}, since ${day}`,
    newer: 'Newer',
    older: 'Older',
  },
  find: {
    label: 'Find an address, or a part of it',
    button: 'Find',
    title: 'Found',
    nobody: 'Nobody here has that in the address.',
    more: (count: number): string =>
      `These are the newest ${formatCount(count)}. To see the others, type more of the address.`,
  },
  export: {
    title: 'Download the list',
    format: 'File',
    formats: { csv: 'CSV', json: 'JSON' },
    consequence: 'It has every address. Keep the file safe, and delete it when you are done.',
    button: 'Download',
  },
  /** For an owner whose sign-in is older than an hour. */
  signInAgain: {
    text: 'You signed in more than an hour ago. Sign in again to see who they are.',
    button: 'Sign in again',
  },
  person: {
    tabTitle: 'Subscriber',
    details: 'What we keep',
    access: 'What you can do',
    state: 'State',
    gets: 'Gets',
    nothingLeft: 'Nothing that is on the page',
    signedUp: 'Signed up',
    confirmed: 'Confirmed',
    notYet: 'Not yet',
    agreed: 'Agreed to',
    source: 'Where',
    refused: 'Refused',
    refusedSince: (day: string, reason: string | null): string =>
      reason === null ? `Since ${day}.` : `Since ${day}. The mail server said: ${reason}`,
    putBackText:
      'Nothing is sent to this address since it refused an email. If it works again, put it back: the next status update goes to it.',
    putBack: 'Put back',
    downloadText: 'All of this, and the emails of the last 30 days, as a JSON file.',
    download: 'Download',
    delete: 'Delete this person',
    question: (address: string): string => `Delete ${address}?`,
    deleteText: (backupDays: number): string =>
      `They get no more status updates, and all of this goes at once. We keep only a code made from the address, so that no import brings them back. They can sign up again themselves. Backups have them for up to ${String(backupDays)} more days.`,
    deleteIt: 'Delete',
  },
  done: {
    deleted: { title: 'Deleted.', text: 'Only a code made from the address is left.' },
    putBack: { title: 'Put back.', text: 'The next status update goes to this address again.' },
  },
  gone: {
    title: 'This person is not here any more.',
    text: 'They have left, or somebody deleted them.',
  },
  queue: {
    title: 'Sending',
    on: 'Status updates go out by email.',
    held: 'Status updates wait for your email provider.',
    off: 'No status updates go out by email until a test email has passed.',
    notSetUp: 'Email is not set up on the server yet.',
    testLink: 'The test email',
    setUpLink: 'What is missing',
    waiting: 'Waiting',
    sending: 'On the way',
    nothing: 'Nothing is waiting.',
    pausedTitle: 'No status updates go out by email at the moment.',
    paused: (since: string, reason: string, next: string): string =>
      `Since ${since} your email provider takes nothing. It says: ${reason}. ${next} As soon as it takes one, all the others follow by themselves. What has waited for four hours is not sent any more.`,
    nextAt: (time: string): string => `We try again at ${time}.`,
    nextNow: 'We are trying again now.',
  },
} as const;
