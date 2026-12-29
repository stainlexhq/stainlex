import type { MemberRole } from '../enums/member-role.enum.js';

/** The person whose session came with a request, as the screens need them (F50, design part 2 §9.3). */
export interface ISignedInMember {
  /** The person's id, for the change log. */
  id: string;
  /** The person's name, for the menu. */
  name: string;
  /** What the person may do. */
  role: MemberRole;
  /** The secret of the session that every form carries, so that no other site can post for the person. */
  formToken: string;
  /** Whether the person signed in within the last hour, which dangerous actions ask for. */
  hasRecentSignIn: boolean;
}
