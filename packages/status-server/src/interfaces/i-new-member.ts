import type { MemberRole } from '../enums/member-role.enum.js';

/** A person an owner adds before they are needed (F50, design part 2 §9.3). */
export interface INewMember {
  /** What they are called. */
  name: string;
  /** The address they are matched by once, in the one spelling the database has. */
  email: string;
  /** What they may do. */
  role: MemberRole;
}
