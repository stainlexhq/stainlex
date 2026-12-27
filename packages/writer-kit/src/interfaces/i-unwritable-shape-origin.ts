/**
 * Where one refused shape comes from, beside its registry row (`toRowShape`, task 1312).
 */
export interface IUnwritableShapeOrigin {
  /**
   * What it is, naming its subject and the specific reason, for example
   * `method pets.retrieve: positional, and no string path parameter`: the internal reason, which
   * core puts in the finding's `detail`.
   */
  description: string;
  /** The JSON pointer of its spec node, or `null` for a shape only the config makes. */
  specPointer: string | null;
  /** The config key that makes it, or `null`. */
  configKeyPath: string | null;
  /**
   * The member it belongs to, as the user names it in the config, for example `pets.retrieve`;
   * absent for a shape of the client or the package as a whole.
   */
  subject?: string;
  /**
   * What the user's message names after the row's phrase, for example the parameter `petId`;
   * absent when the subject says enough.
   */
  userDetail?: string;
  /** How to change the config, for a shape that stops the MCP server alone (`IUnwritableShape.mcpServerAdvice`). */
  mcpServerAdvice?: string;
}
