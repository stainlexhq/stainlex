/** A started sign-in at a provider, as the database gives it (F50, design appendix §A, table `signInAttempt`). */
export interface ISignInAttemptRow {
  /** `signInAttempt.codeVerifier`. */
  codeVerifier: string;
  /** `signInAttempt.nonce`. */
  nonce: string;
  /** `signInAttempt.memberId`. */
  memberId: string | null;
  /** `signInAttempt.returnTo`. */
  returnTo: string | null;
}
