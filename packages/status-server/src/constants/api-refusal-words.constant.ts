import type { RefusalStatus } from './refusal-words.constant.js';

/** What the API says for each status, where a call has nothing better to say. A script's author reads it, not a visitor. */
export const apiRefusalWords: Readonly<Record<RefusalStatus, string>> = {
  400: 'The request could not be read.',
  401: 'Could not authenticate. Send an API key that works, as "Authorization: OAuth <key>".',
  403: 'The scope of this API key does not allow this call. An owner of the status page can make another key.',
  404: 'There is nothing at this address. Check the id of the page and the rest of the address.',
  405: 'This address does not take this method. The header Allow lists the ones it takes.',
  408: 'The request did not arrive in time. Send it again.',
  413: 'The request is too large. Send less at once.',
  422: 'The request does not fit what is on the page.',
  429: 'Too many requests. Wait for as many seconds as the header Retry-After says.',
  500: 'Something went wrong here. It is not the fault of your request. Send it again in a minute.',
};
