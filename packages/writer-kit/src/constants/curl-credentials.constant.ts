import { HttpCredentialKind } from '../enums/http-credential-kind.enum.js';
import type { ICurlCredentials } from '../interfaces/i-curl-credentials.js';
import type { IHttpCredential } from '../interfaces/i-http-credential.js';
import { quoteForShell } from './shell-quote.constant.js';

/** Reads a variable in a POSIX shell, in double quotes, so it expands and does not split. */
const readVariable = (variable: string): string => `"$${variable}"`;

/**
 * Writes credentials as curl sends them (F36, task 716).
 *
 * @remarks
 * Only the variable sits in double quotes (`"$ACME_API_KEY"`), so it expands; every literal around
 * it (the header name, the auth keyword) is single-quoted.
 *
 * @param credentials - the credentials, whose variables are shell variable names
 *   (`resolveHttpCredentials`).
 * @returns the query keys and the options.
 */
export function renderCurlCredentials(credentials: readonly IHttpCredential[]): ICurlCredentials {
  const curl: ICurlCredentials = { queryPairs: [], optionLines: [] };
  for (const { kind, name, variables } of credentials) {
    const reads = variables.map(readVariable).join(':');
    switch (kind) {
      case HttpCredentialKind.bearer:
        curl.optionLines.push(`-H ${quoteForShell(`Authorization: ${name} `)}${reads}`);
        break;
      case HttpCredentialKind.basic:
        curl.optionLines.push(`-u ${reads}`);
        break;
      case HttpCredentialKind.header:
        curl.optionLines.push(`-H ${quoteForShell(`${name}: `)}${reads}`);
        break;
      case HttpCredentialKind.query:
        curl.queryPairs.push({ name: encodeURIComponent(name), read: reads });
        break;
    }
  }
  return curl;
}
