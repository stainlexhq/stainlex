/** The change log's words for what a sign-in or an owner does to the people and the keys of the team (F50, design part 2 §9.3). */
export const memberActions = {
  /** Somebody whom nobody added came in, and is a member now. */
  join: 'join',
  /** An added person has their first way to sign in, or a signed-in person one more. */
  addSignInMethod: 'addSignInMethod',
  /** An owner added somebody. */
  add: 'addMember',
  /** Somebody changed what they are called themselves, or an owner did it for them. */
  rename: 'renameMember',
  /** An owner changed what somebody may do. */
  changeRole: 'changeRole',
  /** An owner switched somebody off, which ends their sessions too. */
  switchOff: 'switchOffMember',
  /** An owner let somebody back in whom one had switched off. */
  letBackIn: 'letMemberBackIn',
  /** An owner signed somebody out on every device. */
  endSessions: 'endSessions',
  /** An owner made an API key. */
  makeKey: 'makeKey',
  /** An owner ended an API key. */
  endKey: 'endKey',
} as const;
