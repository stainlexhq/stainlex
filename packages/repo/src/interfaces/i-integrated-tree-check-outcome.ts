/**
 * How a type check over a merged tree ended (F37 post-merge vetting).
 */
export interface IIntegratedTreeCheckOutcome {
  /** Whether the check passed. */
  readonly isPassed: boolean;
  /** The command that ran, as a user would type it, for the diagnostic. */
  readonly command: string;
  /** The head and tail of what the check printed, LF only; empty when it printed nothing. */
  readonly outputExcerpt: string;
  /**
   * The tree's files the check's output names, repo-relative with `/`, sorted and each once: where
   * the errors are, read from everything the check printed, not only the excerpt.
   */
  readonly flaggedPaths: readonly string[];
  /**
   * Each error the check printed that is not an unresolved module, as `path: message` with the
   * position left out (a shifted line is the same error), sorted, a repeated error as many times as
   * it is printed. Post-merge vetting compares these between a merged tree and its parent (G2).
   */
  readonly errors: readonly string[];
  /**
   * Each unresolved-module error (a package the machine cannot resolve), in the same form: an
   * environment fact, not a property of the code, so vetting leaves it out of the comparison and
   * records it once per run (G2).
   */
  readonly unresolvedModuleErrors: readonly string[];
  /**
   * Whether the checker prints follow-on errors for an unresolved import, such as pyright's
   * `Type of "mark" is unknown` for `@pytest.mark` without pytest: `true` for Python's pyright and
   * mypy, `false` for tsc and go vet (G2 round 2). Only then may vetting take a new error for a
   * follow-on of an unresolved third-party import.
   */
  readonly isUnresolvedImportCascading: boolean;
  /**
   * Whether the tree was checked against the output of another target of the same run: a CLI against its new Go
   * SDK. An earlier tree can then fail for that output alone, so its failure never excuses the merge's.
   */
  readonly isCheckedAgainstDependency: boolean;
  /**
   * The top-level Python modules the tree holds (each directory and `.py`/`.pyi` file at its root and
   * under `src/`), sorted, for a checker whose unresolved imports cascade; empty otherwise. An
   * unresolved import of one of these is local, so its follow-on errors are the code's (fix round 1).
   */
  readonly treeModuleNames: readonly string[];
}
