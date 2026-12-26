import type { IMcpBasicOptions } from './i-mcp-basic-options.js';

/** Which client options a caller's `Authorization` header fills over HTTP (M9 task 751). */
export interface IMcpAuthorizationOptions {
  /** The option of the first bearer or OAuth2 token scheme, or `null` when the API has none. */
  readonly bearer: string | null;
  /** The two options of the first basic scheme, or `null` when the API has none. */
  readonly basic: IMcpBasicOptions | null;
}
