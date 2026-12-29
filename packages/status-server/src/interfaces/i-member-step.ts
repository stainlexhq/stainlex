import type { MemberRole } from '../enums/member-role.enum.js';
import type { IMemberNames } from './i-member-names.js';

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
  /** What it calls them, and what they were called until then. */
  names?: IMemberNames;
  /** The API keys it ends, by `apiToken.id`. */
  endedKeyIds?: readonly string[];
}
