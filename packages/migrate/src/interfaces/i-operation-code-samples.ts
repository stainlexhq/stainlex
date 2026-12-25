import type { JsonValue } from '@stainlex/config';

/**
 * One operation that carries hand-written `x-codeSamples`.
 */
export interface IOperationCodeSamples {
  /** The operation's path, as the spec writes it. */
  path: string;
  /** The operation's HTTP method, lower case. */
  method: string;
  /** The samples as written, each expected to be `{ lang, label, source }`. */
  samples: readonly JsonValue[];
  /** The languages the operation's own `x-stainless-snippets` already sets. */
  writtenLanguages: readonly string[];
}
