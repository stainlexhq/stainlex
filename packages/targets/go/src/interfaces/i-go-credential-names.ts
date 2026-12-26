/** The names the API's credentials travel under, whose values no log and no message of the CLI's shows (ruling R45). */
export interface IGoCredentialNames {
  /** The header names. */
  headers: readonly string[];
  /** The query parameter names, exactly as sent. */
  queryParams: readonly string[];
}
