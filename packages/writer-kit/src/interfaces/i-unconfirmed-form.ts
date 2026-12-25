/**
 * Something a target writes in a form no pinned Stainless SDK shows (UNCONFIRMED), for the support matrix.
 * It is written, so it is no row of the target's refusal registry (`IRefusalRegistryEntry`).
 */
export interface IUnconfirmedForm {
  /** Its id in the target's design, for example `U-1`. */
  id: string;
  /** What is written, in the user's words. */
  description: string;
}
