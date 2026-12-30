/** The names of the request limits (F50, design appendix §D). Over one, the answer is 429 with `Retry-After`. */
export enum RouteLimit {
  /** What a session may read. */
  read = 'read',
  /** What a session may change. */
  write = 'write',
  /** What an IP address may ask of an open route. */
  open = 'open',
  /** Tries to sign in, for an IP address and for an account. */
  signIn = 'signIn',
  /** Sign-ups of subscribers. */
  signUp = 'signUp',
  /** Calls with one API key. */
  api = 'api',
}
