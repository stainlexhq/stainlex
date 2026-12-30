/** What holds for the sign-in link of the host (F50, design part 2 §9.5). */
export const signInLinkRules = {
  /** Its name in `signInAttempt.method` and `session.method`. */
  method: 'hostLink',
  /** Where its page is; the token follows. */
  pathPrefix: '/sign-in/link/',
  /** How long it works: 15 minutes. */
  lifetimeMs: 15 * 60 * 1000,
  /** The change log's word for making one, which the host does. */
  makeAction: 'makeSignInLink',
  /** The change log's word for signing in with one. Every owner is told of these rows. */
  useAction: 'useSignInLink',
} as const;
