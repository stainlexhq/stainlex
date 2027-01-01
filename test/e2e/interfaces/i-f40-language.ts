import type { IF40ActionRun } from './i-f40-action-run.js';

/** A check toolchain that lacks the tool the SDK's test step runs, and how the run says so. */
export interface IF40MissingTestTool {
  /** Makes the toolchain below the workspace's root and returns the variables that name it. */
  readonly createVariables: (root: string) => Readonly<Record<string, string>>;
  /** What the run prints. */
  readonly message: RegExp;
}

/** What differs between the languages in F40's acceptance: the target, its tools and its artefact. */
export interface IF40Language {
  /** The target's name in `stainlex.yml`; its SDK repository is cloned to `out/<target>`. */
  readonly target: string;
  /** The target's `options`, as lines of `stainlex.yml` below its name and repository; may be empty. */
  readonly options: string;
  /**
   * Whether the writer takes the fixture's streaming and file upload methods. Where it does not yet, the
   * API repository leaves those two resources and the README examples, which use them, out of its config.
   */
  readonly isStreamingAndUploadWritten: boolean;
  /** A custom file on `next`, by path and content, which the merge must keep. */
  readonly customFile: readonly [path: string, content: string];
  /** The variables that keep the language's tools offline, on the seeded caches. */
  readonly environment: Readonly<Record<string, string>>;
  /** The setup actions a generated workflow needs for the language's tools; none for TypeScript. */
  readonly setupActions: readonly string[];
  /** The artefact line of the comment; its first group is the path to install. */
  readonly artefactLine: RegExp;
  /** The negative control of the merge's test step; `null` where the tool comes with the machine. */
  readonly missingTestTool: IF40MissingTestTool | null;
  /**
   * Installs the artefact into a fresh project with the command the comment gives, and uses it.
   *
   * @param root - the workspace's root, for the project.
   * @param artefact - the artefact's absolute path, in the preview's output directory.
   * @returns how the last command ended, with the installed package's name as its output.
   */
  readonly install: (root: string, artefact: string) => IF40ActionRun;
}
