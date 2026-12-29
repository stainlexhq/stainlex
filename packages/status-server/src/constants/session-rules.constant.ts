/** How long a session lives and what its cookie is called (F50, design part 2 §9.3 and part 3 §15). */
export const sessionRules = {
  /**
   * A browser takes a cookie whose name begins with `__Host-` only over HTTPS, for this host alone and for all its paths,
   * so no neighbouring host can set or read it.
   */
  cookieName: '__Host-session',
  /** Seven days from the sign-in, however much the session is used. */
  lifetimeMs: 7 * 24 * 60 * 60 * 1000,
  /** How long after the sign-in a dangerous action needs no new one: an hour. */
  recentSignInMs: 60 * 60 * 1000,
  /** How far the clocks of two servers may differ: a session that ends later than now allows by more is not believed. */
  clockToleranceMs: 60 * 1000,
} as const;
