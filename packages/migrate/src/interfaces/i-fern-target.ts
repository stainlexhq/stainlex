/**
 * One SDK Fern generates, as the config file names it and mapped to a stainlex target.
 */
export interface IFernTarget {
  /** The stainlex target name, such as `python`. */
  target: string;
  /** The registry package name, or `null` when the file names none. */
  packageName: string | null;
  /** The registry the package is published to (`npm`, `pypi`, ...), or `null`. */
  registry: string | null;
  /** Where Fern writes the SDK on this machine, absolute and POSIX, or `null` when it writes to GitHub. */
  outputPath: string | null;
  /** The GitHub repository the SDK is pushed to, or `null`. */
  productionRepo: string | null;
  /** The CLI binary name (the CLI generator's `config.binaryName`), or `null`. */
  binaryName: string | null;
  /** The Homebrew tap the CLI is published to, `owner/homebrew-name`, or `null`. */
  homebrewTap: string | null;
}
