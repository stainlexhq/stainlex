/** Who came back from a sign-in (F50, design part 2 §9.2 and §9.3). */
export interface ISignInIdentity {
  /** Who vouches for the person, such as a provider's issuer address. */
  issuer: string;
  /** The provider's own lasting id of the person; never an email address. */
  subject: string;
  /** The person's name as the provider gives it. */
  name: string;
  /**
   * The person's email address, only if this provider vouches that it is theirs; `null` when it gives none, does not say so,
   * or is not to be believed. `MemberMatchService` finds an added person by it, so an address that is not sure is a way into
   * somebody else's account.
   */
  email: string | null;
}
