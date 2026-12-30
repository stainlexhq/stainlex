import type { MemberRole } from '../enums/member-role.enum.js';

/** A sign-in link that was just made (F50, design part 2 §9.5). */
export interface ISignInLink {
  /** The whole address. It holds the secret, which is kept nowhere: show it once, and never log it. */
  address: string;
  /** What the person may do. */
  role: `${MemberRole}`;
  /** When it stops working. */
  expiresAt: Date;
}
