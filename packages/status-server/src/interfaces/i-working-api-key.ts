import type { IApiKeyCaller } from './i-api-key-caller.js';

/** An API key that came with a request and works. */
export interface IWorkingApiKey extends IApiKeyCaller {
  /** When its last use was noted, in milliseconds since 1970; `null` for never. */
  lastUsedAt: number | null;
}
