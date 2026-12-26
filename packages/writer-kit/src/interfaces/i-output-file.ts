import type { IScaffoldRule } from './i-scaffold-rule.js';

/**
 * One file a target writer produces, held in memory until the output file writer commits it.
 *
 * @remarks
 * `path` is POSIX and relative to the output root, so the SDK model, the writers and the formatters
 * never see an operating-system path (P3). Only `OutputFileWriterService` converts it for the OS, and
 * it rejects an absolute path or one that climbs out of the root.
 */
export interface IOutputFile {
  /** POSIX path relative to the output root, e.g. `src/resources/users.ts`. */
  path: string;
  /** The file's text. The writer normalises its line endings; the producer need not. */
  content: string;
  /**
   * Marks a copy of the user's own file, such as the OpenAPI target's unchanged spec (F32): its text
   * is written as it is, with no change to its line endings or to its last line. Absent for a
   * generated file.
   */
  isVerbatim?: boolean;
  /**
   * Whether the file is written with the executable bit (mode `0o755`), as a script is. Absent or
   * `false` leaves the mode to the system's default. It is a mode, not content: it is not part of
   * the file's bytes, and where chmod does nothing (Windows) it has no effect.
   */
  isExecutable?: boolean;
  /**
   * Marks a scaffold file: written only when neither it nor an equivalent the rule names exists,
   * and never overwritten or deleted (M20 D222). Absent for a generated file. Read only for a
   * writer with `ownedPaths` set, whose every file outside the owned prefixes must carry one.
   */
  scaffold?: IScaffoldRule;
}
