import type { HeldFormReason } from '../constants/held-form-words.constant.js';

/** The way on from a page that says no. */
export interface IRefusalNext {
  /** Where its button leads. */
  path: string;
  /** What the button says. */
  label: string;
}

/** What a page that says no tells the person. */
export interface IRefusalWords {
  /** The heading. */
  title: string;
  /** One sentence on what to do. */
  text: string;
  /** What to type in a terminal, when that is the way on. */
  command?: string;
  /** Whether signing in is the way on, so that the page has a button for it. */
  isSignInNext?: boolean;
  /** Whether nobody can sign in at all yet, so that no button offers it. */
  isWithoutSignIn?: boolean;
  /** Why the form that was sent is kept on the page, when it was one; see `RefusalPageService`. */
  heldForm?: HeldFormReason;
  /** Another way on, as a button. */
  next?: IRefusalNext;
}
