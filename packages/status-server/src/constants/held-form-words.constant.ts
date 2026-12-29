import type { IHeldFormWords } from '../interfaces/i-held-form-words.js';

/** Why a form was not taken, though what is in it is kept. */
export type HeldFormReason = 'signedOut' | 'signInTooOld' | 'signedInAnew';

const reasons: Readonly<Record<HeldFormReason, IHeldFormWords>> = {
  /** The session is over. */
  signedOut: {
    title: 'Sign in to go on',
    text: 'You are signed out by now. Nothing was changed yet, and this page keeps what you sent. Sign in, then come back to this tab.',
    isSignInNeeded: true,
  },
  /** The session goes on, but the change is a dangerous one. */
  signInTooOld: {
    title: 'Sign in again to go on',
    text: 'This change needs a sign-in from the last hour. Nothing was changed yet, and this page keeps what you sent. Sign in again, then come back to this tab.',
    isSignInNeeded: true,
  },
  /** The form was opened in another session than the one that sends it. */
  signedInAnew: {
    title: 'Go on with your change?',
    text: 'You signed in after you opened this form, so nothing was changed yet.',
    isSignInNeeded: false,
  },
};

/** What the page says that keeps a form (F50, task 1759). */
export const heldFormWords = {
  ...reasons,
  /** Before the name of whoever is signed in. */
  signedInAs: 'You are signed in as',
  /** After the text, when the form came with a file: a page cannot give one back. */
  imageLost: 'The image you chose is not kept. Go on, then choose it again.',
  signIn: 'Sign in, in a new tab',
  goOn: 'I am signed in, go on',
  send: 'Go on',
  leave: 'Leave it',
  texts: 'What you wrote',
} as const;
