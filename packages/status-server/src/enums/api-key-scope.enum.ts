/**
 * What an API key may do (F50, design part 3 §12): the values of `apiToken.scope`. Each scope holds the ones before it. The
 * routes of the API name the same words in `RouteScope`.
 */
export enum ApiKeyScope {
  /** Reads what the API gives. */
  read = 'read',
  /** Also changes incidents, downtime and components. A key of an agent has this scope at most. */
  write = 'write',
  /** Also what only an owner may do. */
  admin = 'admin',
}
