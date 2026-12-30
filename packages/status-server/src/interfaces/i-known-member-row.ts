import type { MemberRole } from '../enums/member-role.enum.js';

/** A person the database already has, as a way to sign in needs them (F50, design part 2 §9.3). */
export interface IKnownMemberRow {
  /** `member.id`. */
  id: string;
  /** `member.role`. */
  role: MemberRole;
  /** `member.disabledAt`; `null` for somebody who may come in. */
  disabledAt: number | null;
}
