import type { IRefusalWords } from './i-refusal-words.js';

/** What the page of a sign-in that did not work says, and its HTTP status. */
export interface ISignInRefusalWords extends IRefusalWords {
  /** The HTTP status. */
  status: 400 | 403 | 500;
}
