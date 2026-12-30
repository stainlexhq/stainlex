import type { ISubscriberMailRequest } from './i-subscriber-mail-request.js';

/** One invented mail for the user to look at, and for the specs (F50, task 1792). */
export interface IMailSample {
  /** A short name that is also its file name, such as `new-incident`. */
  id: string;
  /** What it is, in a few words, for the page that shows them. */
  label: string;
  /** What to make the mail of. */
  request: ISubscriberMailRequest;
}
