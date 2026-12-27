/**
 * `targets.cli.publish.homebrew` (F30, F39): the Homebrew formula published for the CLI.
 */
export interface ICliHomebrewPublishConfig {
  /** The Homebrew tap repository, `org/homebrew-name`. */
  readonly tap_repo?: string;
  /** The formula's homepage. */
  readonly homepage?: string;
  /** The formula's description. */
  readonly description?: string;
}
