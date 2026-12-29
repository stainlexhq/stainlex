/** Why the host gets no sign-in link (F50, design part 2 §9.5). */
export enum SignInLinkRefusal {
  /** What was given is not an email address. */
  emailUnreadable = 'emailUnreadable',
  /** The person is new, or was disabled, and nobody said what they may do. */
  roleNeeded = 'roleNeeded',
  /** The page would be left without an owner. */
  ownerNeeded = 'ownerNeeded',
}
