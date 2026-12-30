import { pageWords } from '@stainlex/status';

import type { ISubscriberPageWords } from '../interfaces/i-subscriber-page.js';
import type { RefusalStatus } from './refusal-words.constant.js';

const { signUp } = pageWords;

/** The words of the pages of the subscriber port, and of the mail that asks to confirm (F50, design part 2 §10.1). */
export const subscriberWords = {
  confirm: {
    title: 'Confirm your emails',
    button: 'Confirm',
    changed: 'Your choice has changed since you opened this page. Look again, then confirm.',
    notYou: 'If you did not ask for this, close the page. You get no emails then.',
  },
  confirmed: { title: 'You are signed up', text: signUp.promise },
  dead: {
    title: 'This link does not work any more',
    text: 'A link that nobody confirms works for 7 days. You can sign up again on the status page.',
  },
  refused: { title: 'That did not work', text: signUp.refused },
  openPage: 'Open the status page',
  signUpAgain: 'Back to the status page',

  /** Where the person asked, as it is kept until they confirm. */
  formSource: (publicUrl: string): string => `The form on ${publicUrl}`,
  /** Where the person agreed, as it is kept with their subscription. */
  confirmedSource: (publicUrl: string): string =>
    `The form on ${publicUrl}, confirmed by the link in the email`,

  mail: {
    subject: (pageName: string): string => `Confirm your emails from ${pageName}`,
    request: (pageName: string): string =>
      `Someone signed this address up for emails about ${pageName}. To get them, open this page and confirm:`,
    notYou:
      'If it was not you, ignore this mail. You get no updates, and the address is deleted after 7 days.',
  },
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
