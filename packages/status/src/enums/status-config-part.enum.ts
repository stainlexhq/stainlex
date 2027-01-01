/**
 * The parts of the status page that `status.yml` switches on (F50, design appendix §B). A wrong setting or a missing
 * secret switches off its own part and no other.
 */
export enum StatusConfigPart {
  /** `publicUrl`. */
  publicAddress = 'publicAddress',
  /** `adminUrl`. */
  admin = 'admin',
  /** `publishTo`: the one part that writing without the admin needs. */
  publishing = 'publishing',
  /** `backupTo`. */
  backup = 'backup',
  /** `monitorHistory`. */
  monitorHistory = 'monitorHistory',
  /** `heartbeatUrl`. */
  heartbeat = 'heartbeat',
  /** `trustedProxies`: without it no proxy is trusted. */
  trustedProxies = 'trustedProxies',
  /** `signIn.google`. */
  googleSignIn = 'googleSignIn',
  /** `signIn.github`. */
  githubSignIn = 'githubSignIn',
  /** `signIn.microsoft`. */
  microsoftSignIn = 'microsoftSignIn',
  /** `signIn.oidc`. */
  openIdConnectSignIn = 'openIdConnectSignIn',
  /** `signIn.emailLink`; it needs {@link email}. */
  emailLinkSignIn = 'emailLinkSignIn',
  /** `email`. */
  email = 'email',
  /** `subscriberUrl`; it needs {@link email}. */
  subscriberSignUp = 'subscriberSignUp',
  /** `teamAlerts.slackWebhook`. */
  slackAlerts = 'slackAlerts',
  /** `teamAlerts.email`; it needs {@link email}. */
  emailAlerts = 'emailAlerts',
}
