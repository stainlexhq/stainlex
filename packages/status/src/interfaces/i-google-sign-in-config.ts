import type { ISignInProviderConfig } from './i-sign-in-provider-config.js';

/** `signIn.google` of `status.yml` (F50, design part 2 §9.2). */
export interface IGoogleSignInConfig extends ISignInProviderConfig {
  /** The one Workspace domain whose people may sign in. */
  domain: string;
}
