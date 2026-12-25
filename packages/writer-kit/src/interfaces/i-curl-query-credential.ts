/** One API key a curl snippet's query carries (F36, task 716). */
export interface ICurlQueryCredential {
  /** The query parameter's name, URL-encoded. */
  name: string;
  /** The shell read of the key's variable, double-quoted so it expands: `"$ACME_QUERY_KEY"`. */
  read: string;
}
