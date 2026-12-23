/** One request the fake Postman API received; it never holds the API key (spec support). */
export interface IFakePostmanRequestRecord {
  /** The HTTP method, upper case. */
  method: string;
  /** The URL path, without its query. */
  path: string;
  /** The `workspace` query parameter, or `null` when the request sent none. */
  workspace: string | null;
}
