/** Who came back from a sign-in (F50, design part 2 §9.2 and §9.3). */
export interface ISignInIdentity {
  /** Who vouches for the person, such as a provider's issuer address. */
  issuer: string;
  /** The provider's own lasting id of the person; never an email address. */
  subject: string;
  /** The person's name as the provider gives it. */
  name: string;
  /** The person's email address; `null` when the provider gives none, or none that may be kept. */
  email: string | null;
}
