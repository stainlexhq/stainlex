/**
 * One email address of a person at GitHub, of which more is not read (F50, design part 2 §9.3). Source, read on
 * 2026-12-29: https://docs.github.com/en/rest/users/emails#list-email-addresses-for-the-authenticated-user.
 */
export interface IGithubEmail {
  /** The address. */
  email: string;
  /** Whether it is the one that the person chose as their first. */
  primary: boolean;
  /** Whether the person has shown GitHub that it is theirs. */
  verified: boolean;
}
