import type { MemberRole } from '../enums/member-role.enum.js';

/** An open session and its person, as the database gives them. */
export interface ISessionRow {
  /** `member.id`. */
  id: string;
  /** `member.name`. */
  name: string;
  /** `member.role`. */
  role: MemberRole;
  /** `session.formToken`. */
  formToken: string;
  /** `session.freshAt`: when the person signed in, in milliseconds since 1970. */
  freshAt: number;
}
