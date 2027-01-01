import type { ISignUpSettings } from './i-sign-up-settings.js';

/** What a publishing pass is told once (F50, design part 1 §5.1). */
export interface IPublishSettings {
  /** The page to publish. */
  pageId: string;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** Where readers sign up for emails, from `status.yml`; without it, or before a test email has passed, the page has no form for that. */
  signUp?: ISignUpSettings | undefined;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
  /** Whether to leave out the team's own CSS, header and footer, for the day when a style hides the news (D263). */
  isPlain?: boolean;
}
