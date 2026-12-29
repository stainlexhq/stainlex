/** Why a sign-in did not work (F50, design part 2 §9.2 and §9.3). Each has its words in `sign-in-refusal-words.constant.ts`. */
export enum SignInRefusal {
  /** The attempt is unknown, used, too old, or was started in another browser. */
  attemptOver = 'attemptOver',
  /** The person said no at the provider, or the provider did not let them into the app: it says the same for both. */
  cancelled = 'cancelled',
  /** The provider could not be reached, or did not answer as a provider does. */
  providerUnavailable = 'providerUnavailable',
  /** The provider's answer is not what this attempt asked for, or is not signed by the provider. */
  answerNotGenuine = 'answerNotGenuine',
  /** The person is who they say, and the method's rule does not let them in. */
  notAllowed = 'notAllowed',
  /** The person did not let the provider tell whether they are a member. */
  membershipHidden = 'membershipHidden',
  /** The person did not let the provider tell their email address. */
  emailHidden = 'emailHidden',
  /** The provider does not show the person as a member, or does not show this app its members. It says the same for both. */
  membershipNotShown = 'membershipNotShown',
  /** The person has an account here with another way to sign in. */
  knownByAnotherMethod = 'knownByAnotherMethod',
  /** The sign-in that a person wants to add belongs to somebody else here. */
  usedByAnotherMember = 'usedByAnotherMember',
  /** An owner has switched the person off. */
  memberDisabled = 'memberDisabled',
}
