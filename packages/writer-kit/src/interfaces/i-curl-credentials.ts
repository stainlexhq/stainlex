import type { ICurlQueryCredential } from './i-curl-query-credential.js';
import type { ITargetWarning } from './i-target-warning.js';

/** What a curl snippet sends its credentials as, each read from an environment variable (F36, task 716). */
export interface ICurlCredentials {
  /** The API keys the query carries, each read from its variable. */
  queryPairs: ICurlQueryCredential[];
  /** The curl options: `-H 'Authorization: Bearer '"$VARIABLE"`, `-u "$ID:$SECRET"`, an API-key header. */
  optionLines: string[];
  /** A credential whose variable is not a shell variable name, which leaves the snippet out. */
  warnings: ITargetWarning[];
}
