import type { NewMemberRole } from '../enums/new-member-role.enum.js';

/** What every sign-in provider of `status.yml` needs (F50, design appendix §B). */
export interface ISignInProviderConfig {
  /** The id of the app made at the provider. */
  clientId: string;
  /** The secret of that app. */
  clientSecret: string;
  /** The role of a person who passes the provider's rule and is not yet known. */
  newMembers: NewMemberRole;
}
