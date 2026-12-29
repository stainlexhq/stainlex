/** How long a started sign-in is good for, and what its cookie is called (F50, design part 2 §9.2). */
export const signInAttemptRules = {
  /**
   * The name of the cookie that ties an attempt to its browser. A browser takes a `__Host-` cookie only over HTTPS and for
   * this host alone, so no neighbouring host can plant one.
   */
  cookieName: '__Host-sign-in',
  /** Ten minutes: enough for a password, a second factor and a phone in another room. */
  lifetimeMs: 10 * 60 * 1000,
} as const;
