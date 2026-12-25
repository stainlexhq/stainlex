/** The names the API's credentials travel under, whose values a CLI never prints (ruling R45). */
export interface ICliCredentialNames {
  /** The header names. */
  headers: readonly string[];
  /** The query parameter names, exactly as sent. */
  queryParams: readonly string[];
}
