/** The names that make up a command-line tool's repository: what the CLI's structural parity compares. */
export interface ICliStructure {
  /** Its files, less its workflows and scripts, by the names `toStructuralName` gives them. */
  readonly files: readonly string[];
  /** Its global flags, in order. */
  readonly globalFlags: readonly string[];
  /** The keys of `.goreleaser.yml`, and those of each block, as `nfpms.formats`. */
  readonly releaseKeys: readonly string[];
  /** Its workflows' file names. */
  readonly workflows: readonly string[];
  /** Its scripts, by their paths under `scripts/`. */
  readonly scripts: readonly string[];
}
