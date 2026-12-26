import type { IKeptScaffold } from './i-kept-scaffold.js';
import type { IOutputFile } from './i-output-file.js';

/**
 * A target's files, written to a staging directory and not yet committed.
 *
 * @remarks
 * Returned by `OutputFileWriterService.prepare`, and handed back to `commit` or `discard`. For a
 * writer that owns its whole output path the staging directory is a sibling of the output path, and
 * the caller may run commands inside it in between, such as the target's lint and test steps;
 * nothing they leave behind is committed. For a writer with owned paths both the staging and the
 * backup directory sit in the operating system's temp directory, never under the output path
 * (M20 D222).
 */
export interface IPreparedOutput {
  /** The output path as the caller gave it, for messages. */
  outputPath: string;
  /** The absolute output path the files are committed to. */
  rootPath: string;
  /** The staging directory holding the files. */
  temporaryPath: string;
  /** Where the previous output, or each replaced owned file, waits while the new one goes in. */
  backupPath: string;
  /** The files written, normalised and in code-unit path order: exactly what `commit` keeps. */
  files: readonly IOutputFile[];
  /**
   * The POSIX prefixes the writer owns, each ending in `/`; `null` when it owns the whole output
   * path and `commit` swaps the directory.
   */
  ownedPaths: readonly string[] | null;
  /**
   * What the target's own scripts leave in the output path (`ITargetWriter.listScriptOutputs`), which
   * `commit` replaces rather than refuses, lock files kept; none for a writer with owned paths.
   */
  scriptOutputs: readonly string[];
  /** The scaffold files not written because they or an equivalent exist, in path order. */
  keptScaffolds: readonly IKeptScaffold[];
  /**
   * The kept scaffold files that an interrupted first build may have left half written: no build has
   * finished yet, and they hold only the start of what stainlex writes there.
   */
  halfWrittenScaffoldPaths: readonly string[];
}
