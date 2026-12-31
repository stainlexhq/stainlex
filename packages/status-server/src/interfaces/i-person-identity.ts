/** Who somebody of an account is here. */
export interface IPersonIdentity {
  /** Their id here. */
  id: string;
  /** Whether an earlier import brought them as active: then the team has kept them, and the question is not about them again. */
  isKeptBefore: boolean;
}
