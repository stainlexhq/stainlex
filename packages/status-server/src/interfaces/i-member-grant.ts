import type { MemberRole } from '../enums/member-role.enum.js';

/** A person who may come in, new or known, and what they may do (F50, design part 2 §9.3). */
export interface IMemberGrant {
  /** The person's id, `member.id`; a new one for a new person. */
  id: string;
  /** The person's email address, in the one spelling the database has. */
  email: string;
  /** What they may do from now on. */
  role: `${MemberRole}`;
  /** Whether the database has all of this already. */
  isUnchanged: boolean;
}
