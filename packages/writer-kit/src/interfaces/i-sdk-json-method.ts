import type { ISdkJsonErrorResponse } from './i-sdk-json-error-response.js';
import type { ISdkJsonSecurityRequirement } from './i-sdk-json-security-requirement.js';

/**
 * One documented HTTP method of a resource (`resources.*.methods.*`, F45, E-16).
 */
export interface ISdkJsonMethod {
  /** Always `http_method`. */
  kind: 'http_method';
  /** The config's method name, for example `create`. */
  name: string;
  /**
   * Its name, as a heading (docs-search reads it, docs-platform
   * `packages/docs-search/src/indexer.ts:73@5ae2b1f`): the summary, else the name (UNCONFIRMED).
   */
  title: string;
  /** `(resource) <path> > (method) <name>` (E-16). */
  stainlessPath: string;
  /** The config key path, for example `resources.accounts.methods.create` (U-9). */
  configRef: string;
  /** The JSON pointer of its operation (U-9). */
  oasRef: string;
  /** The HTTP method, lower case. */
  httpMethod: string;
  /**
   * `<httpMethod> <path>`, for example `post /accounts`: docs-ui and docs-search take the path as
   * what follows the method (docs-platform `packages/docs-ui/src/components/overview.tsx:73`,
   * `markdown/index.ts:50`, `packages/docs-search/src/indexer.ts:74@5ae2b1f`).
   */
  endpoint: string;
  /** The operation's summary, or `null`. */
  summary: string | null;
  /** The operation's description, or `null`. */
  description: string | null;
  /** The deprecation message, `true` for one without a message, else `false`. */
  deprecated: string | boolean;
  /** The schemes its security asks for, every alternative in order, each scheme once (U-7). */
  security: readonly ISdkJsonSecurityRequirement[];
  /** The error responses it declares, in spec order; stainlex's own field. */
  errorResponses: readonly ISdkJsonErrorResponse[];
}
