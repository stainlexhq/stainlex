/** The words of the mail with a sign-in link, which is plain text (F50, design part 2 §9.4). */
export const signInMailWords = {
  /** What the page is called before it has a name. */
  unnamedPage: 'the status page',
  /** The subject; the name of the page follows. */
  subject: 'Sign in to',
  /** Who asked; the name of the page follows. */
  request: 'Someone asked for a link to sign in to the admin of',
  /** Under the link. */
  rules: 'It works once, for 15 minutes, in the browser that asked for it.',
  /** For somebody who did not ask. */
  notYou: 'If it was not you, ignore this mail. Nobody was signed in.',
} as const;
