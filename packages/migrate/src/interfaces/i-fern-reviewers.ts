/**
 * The reviewers of a release pull request, as `generators.yml` lists them under `reviewers` or a
 * generator's `github.reviewers` (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml).
 */
export interface IFernReviewers {
  /** `users[].name`: GitHub user names. */
  users: readonly string[];
  /** `teams[].name`: GitHub team names. */
  teams: readonly string[];
}
