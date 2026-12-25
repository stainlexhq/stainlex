import type { IKeptScaffoldFinding } from './i-kept-scaffold-finding.js';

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
  /**
   * Inspects the user's version of the file, which stainlex never changes, for what the target cannot
   * work with, such as a `package.json` that allows only too old packages (M20 task 1554). Absent when
   * the target needs nothing of it.
   *
   * @param text - the user's text.
   * @returns the findings to report; none when it is fine.
   */
  inspectKept?: (text: string) => readonly IKeptScaffoldFinding[];
}
