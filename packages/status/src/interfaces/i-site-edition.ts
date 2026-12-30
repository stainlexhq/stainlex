import type { ISignUpSettings } from './i-sign-up-settings.js';

/** What the publishing pass knows about the model it makes (F50, design part 1 §5.1). */
export interface ISiteEdition {
  /** The number of the pass, higher than any before: `resolveNextSerial` gives it. */
  serial: number;
  /** When the page last changed; the same for two passes between which it did not. */
  changedAtMs: number;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** Where readers sign up for emails, from `status.yml`; without it, or before a test email has passed, the page has no form for that. */
  signUp?: ISignUpSettings | undefined;
  /** The ids of the files the pass found in `emergency/`; without a store, none. */
  emergencyFileIds: readonly string[];
}
