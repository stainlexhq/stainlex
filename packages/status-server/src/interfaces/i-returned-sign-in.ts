import type { ISignInAttempt } from './i-sign-in-attempt.js';

/** A sign-in whose person came back, in the browser that started it and for the first time (F50, design part 2 §9.2). */
export interface IReturnedSignIn {
  /** The attempt as it was started, for the sign-in method to compare the answer with. */
  attempt: ISignInAttempt;
  /** Who started it while signed in, to add a way to sign in: `member.id`; `null` for a plain sign-in. */
  memberId: string | null;
  /** The page the person wanted, a path of our own admin; `null` for Home. */
  returnPath: string | null;
}
