/** What a curl snippet sends its credentials as, each read from an environment variable (F36, task 716). */
export interface ICurlCredentials {
  /** The `name=$VARIABLE` pairs of the API keys the query carries. */
  queryPairs: string[];
  /** The curl options: `-H "Authorization: Bearer $VARIABLE"`, `-u "$ID:$SECRET"`, an API-key header. */
  optionLines: string[];
}
