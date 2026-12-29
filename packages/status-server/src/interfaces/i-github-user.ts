/**
 * The person whom a token of GitHub stands for, of whom more is not read (F50, design part 2 §9.2). Source, read on
 * 2026-12-29: https://docs.github.com/en/rest/users/users#get-the-authenticated-user.
 */
export interface IGithubUser {
  /** The lasting id. */
  id: number;
  /** The name of the account. The person can change it, and then somebody else can have it. */
  login: string;
  /** The name they show, if they do. */
  name: string | null;
}
