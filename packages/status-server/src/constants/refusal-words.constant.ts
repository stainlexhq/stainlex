import type { IRefusalWords } from '../interfaces/i-refusal-words.js';

/** What the admin says when it does not do what was asked, by HTTP status. Nothing here tells how it works inside. */
export const refusalWords = {
  400: {
    title: 'That did not work',
    text: 'The request could not be read. Go back and try again.',
  },
  401: { title: 'Sign in first', text: 'This needs somebody who is signed in.' },
  403: { title: 'You cannot open this', text: 'Ask an owner of this status page if you need it.' },
  404: { title: 'There is nothing here', text: 'Check the address, or start again from Home.' },
  405: { title: 'That did not work', text: 'This address does not take that kind of request.' },
  408: { title: 'That took too long', text: 'The request did not arrive in time. Try again.' },
  413: { title: 'That is too large', text: 'Send less at once, and try again.' },
  429: { title: 'Too many requests', text: 'Wait a little, then try again.' },
  500: { title: 'Something went wrong here', text: 'It is not your fault. Try again in a minute.' },
} satisfies Record<number, IRefusalWords>;

/**
 * Said instead of the words for 403 when a request does not come from an open page of ours. The honest case is a page left
 * open over a new sign-in, so it says what helps then.
 */
export const forgedRequestWords: IRefusalWords = {
  title: 'That did not work',
  text: 'This did not come from an open page of this admin. Open the page again, then try once more.',
};

/** Said instead of the words for 401 when somebody is signed in, but has been for more than an hour. */
export const recentSignInWords: IRefusalWords = {
  title: 'Sign in again first',
  text: 'This change needs a sign-in from the last hour. Sign in again, then repeat it.',
};

/** The HTTP statuses the admin refuses with. */
export type RefusalStatus = keyof typeof refusalWords;
