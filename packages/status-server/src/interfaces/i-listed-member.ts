import type { IKnownMemberRow } from './i-known-member-row.js';

/** A person of the team as an owner sees them (F50, appendix §A, table `member`). */
export interface IListedMember extends IKnownMemberRow {
  /** What they are called. */
  name: string;
  /** Their email address; `null` when no owner wrote it and no provider vouched for it. */
  email: string | null;
  /** When they were added, or came in for the first time, in milliseconds since 1970. */
  createdAt: number;
  /** When they last signed in; `null` for never. */
  lastSignInAt: number | null;
}
