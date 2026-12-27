import type { IMethodModel } from '@stainlex/sdk-model';

import type { IHttpCredential } from './i-http-credential.js';
import type { IHttpSnippetValue } from './i-http-snippet-value.js';

/** The request a PowerShell snippet sends (F36, M20 task 1571). */
export interface IPowerShellRequest {
  /** The method, for its HTTP method and encoding. */
  method: IMethodModel;
  /** The URL, unquoted, without a credential read in its query. */
  url: string;
  /** The values, whose header and body ones are still to be sent. */
  values: readonly IHttpSnippetValue[];
  /** The credentials, each read from its variable. */
  credentials: readonly IHttpCredential[];
}
