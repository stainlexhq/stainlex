import type { HttpCredentialKind } from '../enums/http-credential-kind.enum.js';

/** One credential an HTTP snippet sends, each part read from an environment variable (F36). */
export interface IHttpCredential {
  /** How it is sent. */
  kind: HttpCredentialKind;
  /** The API key's header or query name, or a bearer token's keyword; `''` for basic. */
  name: string;
  /** The variables read: the key or token, or the username's then the password's. */
  variables: readonly string[];
}
