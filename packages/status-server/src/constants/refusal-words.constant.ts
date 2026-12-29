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

/** The HTTP statuses the admin refuses with. */
export type RefusalStatus = keyof typeof refusalWords;
