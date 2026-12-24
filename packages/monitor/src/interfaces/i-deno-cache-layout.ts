/** The names of what `stainlex monitor setup` writes under the cache directory, and where the rest of the CLI looks. */
export interface IDenoCacheLayout {
  /** The folder under the cache directory that holds one subfolder per Deno version. */
  readonly toolDirectory: string;
  /** The folder under the cache directory that holds Deno's own cache (`DENO_DIR`) with the script libraries. */
  readonly denoDirectory: string;
  /** The Deno executable's file name, without a Windows extension. */
  readonly executableName: string;
  /**
   * The folder under a stainlex checkout where `pnpm seed:deno` puts the pinned Deno executable
   * directly, with no version or platform folder.
   */
  readonly seedDirectory: string;
}
