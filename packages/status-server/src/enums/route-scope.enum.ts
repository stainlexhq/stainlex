/** What must come with a request for a route to answer it (F50, design appendix §D). */
export enum RouteScope {
  /** Nothing: anyone may ask. */
  none = 'none',
  /** The session of a member. No API key opens the route. */
  session = 'session',
  /** An API key that may read. */
  read = 'read',
  /** An API key that may change things. */
  write = 'write',
  /** An API key that may do everything. */
  admin = 'admin',
}
