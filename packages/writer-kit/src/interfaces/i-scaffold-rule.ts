/**
 * When a target writes a scaffold file: a file of the user's project that the target writes once,
 * and never overwrites or deletes (M20 D222, task 1542).
 *
 * @remarks
 * Read by `OutputFileWriterService` only for a writer with `ownedPaths` set. A scaffold file sits
 * outside the owned prefixes, so after the first build it is the user's: a later build writes it
 * again only while neither it nor any equivalent listed here exists.
 */
export interface IScaffoldRule {
  /**
   * POSIX paths relative to the output root, each an equivalent of the scaffold file, such as
   * `astro.config.ts` for `astro.config.mjs`. The file's own path is always implied.
   */
  presentWhenAnyOf: readonly string[];
}
