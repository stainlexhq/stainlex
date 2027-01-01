import { pageWords, toServiceName } from '@stainlex/status';

import type { ISubscriberPageWords } from '../interfaces/i-subscriber-page.js';
import type { RefusalStatus } from './refusal-words.constant.js';

const { signUp } = pageWords;

/** The words of the pages of the subscriber port (F50, design part 2 §10.1). */
export const subscriberWords = {
  confirm: {
    title: 'Confirm your status updates',
    button: 'Confirm',
    changed: 'Your choice has changed since you opened this page. Look again, then confirm.',
    notYou: 'If you did not ask for this, close the page. You get no status updates then.',
  },
  confirmed: { title: 'You are signed up', text: signUp.promise },
  dead: {
    title: 'This link does not work any more',
    text: 'A link that nobody confirms works for 7 days. You can sign up again on the status page.',
  },
  leave: {
    title: 'Stop these status updates?',
    text: 'Press the button, and you get no more status updates from this page.',
    button: 'Stop these updates',
  },
  left: {
    title: 'You get no more status updates',
    text: 'Your address is deleted. We keep only a code made from it, which does not show the address, so that no old list brings you back.',
  },
  notSubscribed: {
    title: 'Nobody gets status updates by this link',
    text: 'You have left already, or a part of the link is missing. If status updates still come, use the link in the newest email.',
  },
  askForLink: {
    hint: 'To change the status updates for an address, or to stop them, have a link sent to it.',
    button: 'Send the link',
  },
  linkAsked: {
    title: 'Check your email',
    text: 'If this address gets our status updates, we send it a link to change them or to leave. If no email comes, try again in ten minutes.',
  },
  linkRefused: { title: 'That did not work', text: 'Check the address, and try again.' },
  manage: {
    title: 'Your status updates',
    text: (pageName: string, address: string): string =>
      `${address} gets status updates about ${toServiceName(pageName)}.`,
    refusing:
      'This address refused our emails, so we stopped. To get status updates again, sign up once more.',
    save: 'Save',
    saved: 'Saved.',
    missing: 'Choose the whole page or at least one component.',
    kept: 'What we keep about you',
    address: 'Address',
    signedUp: 'Signed up',
    confirmed: 'Confirmed',
    agreed: 'You agreed to this',
    source: 'Where you agreed',
    download: 'Download all of it',
    downloadNote: 'The file also lists the emails to you of the last 30 days.',
    leaveNote: 'This deletes your address and all of the above at once.',
  },
  refused: { title: 'That did not work', text: signUp.refused },
  /** What helps whoever has met a limit: when it is over, and what works until then. */
  waitFor: (minutes: number): string => {
    const isLong = minutes > 90;
    const count = isLong ? Math.ceil(minutes / 60) : minutes;
    const unit = isLong ? 'hour' : 'minute';
    return `Too much came at once, perhaps from others in your network. Try again in ${String(count)} ${unit}${count === 1 ? '' : 's'}. The RSS and Atom feeds work meanwhile.`;
  },
  pauseAlert: {
    title: 'Sign-up for status updates is paused',
    text: (count: number, until: string): string =>
      `There were ${String(count)} sign-ups within an hour, which looks like abuse. It goes on by itself at ${until}. The links in emails work meanwhile, also those to leave.`,
  },
  dayPauseAlert: {
    title: 'Sign-up for status updates is paused for the day',
    text: (count: number, until: string): string =>
      `There were ${String(count)} sign-ups within a day. More would use up the emails that your provider sends in a day, and news of an incident needs them. It goes on by itself at ${until}. If these were your readers and your provider takes more, write its limit into email.perDay in status.yml: half of it is for sign-ups. The links in emails work meanwhile, also those to leave.`,
  },
  invitePauseAlert: {
    title: 'Adding subscribers by the API is paused',
    text: (count: number, until: string): string =>
      `The API asked ${String(count)} people within an hour to confirm. If no script of yours does this, somebody has an admin key: end it under People. It goes on by itself at ${until}. The form on the status page works meanwhile.`,
  },
  openPage: 'Open the status page',
  signUpAgain: 'Back to the status page',

  /** Where the person asked, as it is kept until they confirm. */
  formSource: (publicUrl: string): string => `The form on ${publicUrl}`,
  /** The same for somebody whom a key of the API added. */
  apiSource: 'The API of the status page',
  /** Where the person agreed, as it is kept with their subscription. */
  confirmedSource: (askedSource: string): string =>
    `${askedSource}, confirmed by the link in the email`,

  /** Where the person agreed to another choice. */
  changedSource: (publicUrl: string): string =>
    `The page to change the status updates from ${publicUrl}, opened by the link in an email`,
};

/** What this port says when it does not do what was asked. The admin's words would lead a reader to a sign-in. */
export const subscriberRefusalWords: Readonly<Record<RefusalStatus, ISubscriberPageWords>> = {
  400: { title: 'That did not work', text: 'The request could not be read. Try again.' },
  401: { title: 'There is nothing here', text: 'Check the address.' },
  403: {
    title: 'That did not work',
    text: 'This did not come from an open page of ours. Open the page again, then try once more.',
  },
  404: { title: 'There is nothing here', text: 'Check the address.' },
  405: { title: 'That did not work', text: 'This address does not take that kind of request.' },
  408: { title: 'That took too long', text: 'The request did not arrive in time. Try again.' },
  413: { title: 'That is too large', text: 'Send less at once, and try again.' },
  422: { title: 'That did not work', text: 'Something in it does not fit. Try again.' },
  429: { title: 'Too many requests', text: signUp.tooMany },
  500: {
    title: 'Something went wrong here',
    text: 'It is not your fault. Try again in a minute. The RSS and Atom feeds work meanwhile.',
  },
};
