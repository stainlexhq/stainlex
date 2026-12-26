/** The CLI settings of a Fern project that have a stainlex key. */
export interface IFernCliSettings {
  /** The binary name (`targets.cli.binary_name`), or `null` when the file names none. */
  binaryName: string | null;
  /** The Homebrew tap (`targets.cli.publish.homebrew.tap_repo`), or `null` when there is none. */
  homebrewTap: string | null;
}
