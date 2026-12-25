/** How an HTTP snippet sends a credential (F36). */
export enum HttpCredentialKind {
  /** `Authorization: <keyword> <token>`. */
  bearer = 'bearer',
  /** `Authorization: Basic <username:password>`. */
  basic = 'basic',
  /** An API key in a header. */
  header = 'header',
  /** An API key in the query. */
  query = 'query',
}
