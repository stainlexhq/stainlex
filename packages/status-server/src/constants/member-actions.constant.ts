/** The change log's words for what a sign-in does to the people of the team (F50, design part 2 §9.3). */
export const memberActions = {
  /** Somebody whom nobody added came in, and is a member now. */
  join: 'join',
  /** An added person has their first way to sign in, or a signed-in person one more. */
  addSignInMethod: 'addSignInMethod',
} as const;
