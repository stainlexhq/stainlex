import type { MemberRole } from '../enums/member-role.enum.js';

/** What the host asks a sign-in link for (F50, design part 2 §9.5). */
export interface ISignInLinkRequest {
  /** The person's email address, as it was typed. */
  email: string;
  /** What the person may do; left out for the first owner, and for somebody who keeps the role they have. */
  role?: `${MemberRole}`;
  /** `adminUrl` of `status.yml`, which the link's address begins with. */
  adminUrl: string;
}
