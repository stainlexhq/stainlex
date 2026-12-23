/**
 * What a refused shape is about and where its finding is located. Unconfirmed name.
 */
export interface IShapeSubject {
  /** The subject, such as `method cards.retrieve`. */
  description: string;
  /** The JSON pointer of its spec node, or `null` when only the config makes it. */
  specPointer: string | null;
  /** The config key that makes it, or `null` when it has a spec node. */
  configKeyPath: string | null;
  /**
   * The member it is, as the config names it, for example `cards.retrieve`; absent for the package
   * and the client's settings, which are no one member.
   */
  name?: string;
}
