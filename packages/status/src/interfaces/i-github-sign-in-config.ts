import type { ISignInProviderConfig } from './i-sign-in-provider-config.js';

/** `signIn.github` of `status.yml` (F50, design part 2 §9.2). */
export interface IGithubSignInConfig extends ISignInProviderConfig {
  /** The organisation whose members may sign in; it must own the app. */
  organisation: string;
  /** The one team of it that may; without it, every member may. */
  team?: string;
}
