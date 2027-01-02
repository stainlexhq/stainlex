/** The cookie of a browser in which somebody has signed in (F50, design part 2 §9.4). */
export const knownBrowserRules = {
  /** Only this host can set or read it. */
  cookieName: '__Host-known-browser',
  /** Half a year from the last sign-in: a person who comes back after a summer is still known. */
  lifetimeMs: 180 * 24 * 60 * 60 * 1000,
} as const;
