/** Where a person goes who came back from a provider and may come in (F50, design part 2 §9.2 and §9.3). */
export interface IFinishedSignIn {
  /** The path of the next screen, one of our own admin; `null` for Home. */
  path: string | null;
  /** The values of the headers `Set-Cookie` of the new session; `null` when the person was signed in and stays so. */
  cookies: readonly string[] | null;
}
