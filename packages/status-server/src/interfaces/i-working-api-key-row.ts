import type { MemberRole } from '../enums/member-role.enum.js';
import type { IWorkingApiKey } from './i-working-api-key.js';

/** An API key as it is found for a call, with what decides whether it works and how far it reaches. */
export interface IWorkingApiKeyRow extends IWorkingApiKey {
  /** What the person who made it may do now, `member.role`. */
  makerRole: MemberRole;
  /** Whether the page was restored and no owner has confirmed it yet. */
  isPageRestored: 0 | 1;
}
