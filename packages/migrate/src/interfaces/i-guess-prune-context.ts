/**
 * What `ImportedConfigMergeService` reads and records while it takes the source's endpoints out of
 * the guessed resource tree, during one merge.
 */
export interface IGuessPruneContext {
  /** The endpoints the source binds or marks unspecified, `"<verb> <path>"`. */
  mappedEndpoints: ReadonlySet<string>;
  /** The key paths the source's fragments set. */
  mappedPaths: ReadonlyArray<readonly string[]>;
  /** Receives the key path of every guessed method and resource left out. */
  droppedPaths: Array<readonly string[]>;
  /**
   * Receives each guessed endpoint a mapped key replaces without binding it elsewhere, so it ends
   * up unbound and the Note says so.
   */
  unboundEndpoints: string[];
}
