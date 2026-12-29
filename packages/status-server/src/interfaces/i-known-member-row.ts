import type { MemberRole } from '../enums/member-role.enum.js';

/** The person with an email address, as the database gives them. */
export interface IKnownMemberRow {
  /** `member.id`. */
  id: string;
  /** `member.role`. */
  role: MemberRole;
  /** `member.disabledAt`; `null` for somebody who may come in. */
  disabledAt: number | null;
}
