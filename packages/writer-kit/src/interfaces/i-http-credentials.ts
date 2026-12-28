import type { IHttpCredential } from './i-http-credential.js';
import type { ITargetWarning } from './i-target-warning.js';

/** The credentials an HTTP snippet sends, and why it is left out (F36, task 716). */
export interface IHttpCredentials {
  /** The credentials, in the security alternative's order. */
  credentials: IHttpCredential[];
  /** A credential whose variable is not a shell variable name, which leaves the snippet out. */
  warnings: ITargetWarning[];
}
