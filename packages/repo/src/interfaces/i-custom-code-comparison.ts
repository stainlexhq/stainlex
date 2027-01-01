/**
 * Two states of an integrated branch whose custom code is compared, by commit (F37's invariant):
 * before a generated change was carried onto it, and after.
 */
export interface ICustomCodeComparison {
  /** The SDK repository's working directory. */
  readonly repositoryPath: string;
  /** `G_prev`: the generated commit carried before. */
  readonly previousGenerated: string;
  /** `I`: the integrated commit before. */
  readonly previousIntegrated: string;
  /** `G_new`: the generated commit carried after. */
  readonly newGenerated: string;
  /** `I'`: the integrated commit after. */
  readonly newIntegrated: string;
  /** The `extra-files` that release-please edits, beyond the always-excluded files. */
  readonly releaseManagedPaths: readonly string[];
  /** Paths whose conflicts the AST merge or a human resolved (ON-40's exemption). */
  readonly resolvedPaths: readonly string[];
}
