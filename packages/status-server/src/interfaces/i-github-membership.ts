/**
 * What GitHub says about a person's membership of an organisation or of a team, of which more is not read (F50, design
 * part 2 §9.2). Source, read on 2026-12-29: https://docs.github.com/en/rest/orgs/members and
 * https://docs.github.com/en/rest/teams/members.
 */
export interface IGithubMembership {
  /** `active`, or `pending` for a person who was invited and has not accepted. */
  state: string;
  /**
   * In an organisation `admin`, `member` or `billing_manager`, who only sees the bills; in a team `maintainer` or
   * `member`.
   */
  role: string;
}
