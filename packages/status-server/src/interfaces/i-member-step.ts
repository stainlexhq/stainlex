import type { MemberRole } from '../enums/member-role.enum.js';

/** What a change does to a person, as the change log has it. */
export interface IMemberStep {
  /** The word of `memberActions`. */
  action: string;
  /** The person, `member.id`. */
  id: string;
  /** Whether the change makes the person. */
  isNew?: boolean;
  /** The role it gives them, when it gives one. */
  role?: MemberRole;
  /** The API keys it ends, by `apiToken.id`. */
  endedKeyIds?: readonly string[];
}
