/**
 * One name a v2 SDK declares, for the name-clash check: Go refuses two declarations of one name in
 * one scope, so two of these with the same scope and name are refused before any is written.
 */
export interface IGoDeclaredName {
  /** Where the name lives: a package (`package acme`) or a type's fields and methods (`type Card`). */
  scope: string;
  /** The Go identifier, for example `CardState`. */
  name: string;
  /** What declares it, for the refusal's description, for example `model Card property state`. */
  source: string;
  /**
   * The declared model whose params form holds the inline type of this name, or whose member this is; absent for
   * every other name. A clash of such a name leaves out that model, not the whole SDK.
   */
  ownerModelName?: string;
}
