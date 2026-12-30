/**
 * Where readers sign up for emails, and who sends them (F50, design part 2 §10). The page has the form only while a test email
 * of this very sender has passed: else it would promise a mail that never comes.
 */
export interface ISignUpSettings {
  /** `subscriberUrl` of `status.yml`. */
  subscriberUrl: string;
  /** The sender, as `toMailSender` names it. */
  mailSender: string;
}
