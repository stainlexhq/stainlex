import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a target's output path already holds something this build would not write: a `.git`
 * entry, or any file or directory outside the build's own output files.
 *
 * @remarks
 * Exit `2`, invalid usage: the workspace file points the output at a directory stainlex does not
 * own. Writing replaces the whole output path, so going ahead would delete that content (P5:
 * custom code is never overwritten). Adopting an existing SDK repository, with its history and
 * custom code kept, is F37, which M0 does not have. It is raised before anything is written, so
 * the output path is untouched.
 *
 * A target with owned paths (M20's docs site) writes into the user's own tree, so moving the output
 * path is not the answer there: its refusals say what to do about the one path they name.
 */
export class OutputPathNotOwnedException extends DomainException {
  readonly code = 'outputPathNotOwned';

  readonly exitCode = 2;

  /**
   * @param outputPath - the output path, as the caller gave it.
   * @param content - what is there that the build would not write, worded for the user, for example
   *   `'.git'` or `'src/custom.ts', which this build does not write`.
   * @param ownedPathAdvice - what to do about it, for a target with owned paths or a file an earlier build may have
   *   written; `null`, the default, for anything else in an output path the target owns whole.
   */
  constructor(
    readonly outputPath: string,
    content: string,
    ownedPathAdvice: string | null = null,
  ) {
    super(
      ownedPathAdvice !== null
        ? `Refusing to write to ${outputPath}: it holds ${content}. ${ownedPathAdvice}`
        : `Refusing to write the SDK to ${outputPath}: it holds ${content}, and a build replaces everything there. Adopting an existing SDK repository with its history and custom code (F37) is not in M0; point the target's output_path in the workspace file at an empty or new directory instead.`,
      [outputPath],
    );
  }
}
