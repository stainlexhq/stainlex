/** What holds for the page a person wanted before they had to sign in (F50, task 1759). */
export const returnPathRules = {
  /** The name of the field, in a form and in the query of `/sign-in`. */
  fieldName: 'returnTo',
  /** The page that says to go back to the tab whose form waits, for somebody who signed in in another one. */
  signedInPath: '/signed-in',
  /** The name of the cookie that keeps it for the link of the host, which is opened from a terminal. */
  cookieName: '__Host-return-to',
  /** Half an hour: enough to wake a colleague, and for the 15 minutes of the link they make. */
  lifetimeMs: 30 * 60 * 1000,
  /** The longest path, in characters. No screen has one near it. */
  maxLength: 500,
} as const;
