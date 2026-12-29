import type { ISignedInMember } from './i-signed-in-member.js';

/** A session that is open, as a request brought it (F50, design part 2 §9.3). */
export interface ISession {
  /** The hash of the session's secret. It names the session, and nobody can sign in with it. */
  tokenHash: string;
  /** Whose session it is, as the person is now and not as they were at the sign-in. */
  member: ISignedInMember;
}
