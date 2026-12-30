import type { ISignInAttempt } from './i-sign-in-attempt.js';

/** A sign-in that was just started (F50, design part 2 §9.2). */
export interface IStartedSignIn {
  /** The attempt, for the sign-in method. */
  attempt: ISignInAttempt;
  /** The value of the header `Set-Cookie` that ties the attempt to this browser. It holds a secret: it goes nowhere else. */
  cookie: string;
}
