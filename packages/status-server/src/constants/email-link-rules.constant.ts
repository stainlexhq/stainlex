/** What holds for the sign-in link by email (F50, design part 2 §9.4). */
export const emailLinkRules = {
  /** Its name in the address of its form, in `signInAttempt.method`, `session.method` and `memberIdentity.issuer`. */
  method: 'emailLink',
  /** The name of the form's field with the address. */
  addressField: 'email',
  /**
   * The name of the cookie that ties the links to the browser that asked. It is not the one of the providers, so that a try
   * with a provider does not end a link that is on its way.
   */
  cookieName: '__Host-email-link',
  /** How long a link works: 15 minutes. */
  lifetimeMs: 15 * 60 * 1000,
} as const;
