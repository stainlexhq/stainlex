/** Where a request flag's value is sent: the one location field its `requestflag.Flag` sets (M10 design §3.3). */
export enum CliFlagLocation {
  /** A path parameter: `PathParam`. */
  path = 'path',
  /** A query parameter: `QueryPath`. */
  query = 'query',
  /** A request header: `HeaderPath`. */
  header = 'header',
  /** One property of the request body: `BodyPath`. */
  body = 'body',
  /** The whole request body: `BodyRoot`. */
  bodyRoot = 'bodyRoot',
}
