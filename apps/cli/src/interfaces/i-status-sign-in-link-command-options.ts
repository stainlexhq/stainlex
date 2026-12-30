/**
 * The flags of `stainlex status sign-in-link`, as commander parses them (F50, design appendix §C).
 */
export interface IStatusSignInLinkCommandOptions {
  /** `--email`: the person's email address. */
  email: string;
  /** `--role`: what the person may do; absent for the first owner, and to keep the role somebody has. */
  role?: 'owner' | 'editor' | 'viewer';
  /** `--state`: the status database. */
  state: string;
}
