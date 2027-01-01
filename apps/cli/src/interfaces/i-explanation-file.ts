/**
 * One file of `packages/diagnostics/explanations/`: what a diagnostic code means to the person who got it. The wiki page
 * `diagnostic-explanations-v1.md` (conventions) describes the format.
 */
export interface IExplanationFile {
  /** What went wrong, in one or two sentences. */
  readonly whatHappened: string;
  /** The usual causes, the most common first. */
  readonly causes: readonly string[];
  /** An input that raises the code, and the same input corrected. */
  readonly example: IExplanationExample;
  /** When the code may be ignored, and what happens then. */
  readonly ignoring: string;
  /** Related codes, each with its difference from this one. */
  readonly related: Readonly<Record<string, string>>;
}

/** The example of an explanation. */
export interface IExplanationExample {
  /** The input that raises the code. */
  readonly broken: IExplanationInput;
  /** The message it gives, with `…` for each part that differs from run to run. */
  readonly message: string;
  /** What differs in the corrected input; the rest is as in `broken`. */
  readonly fixed: Partial<IExplanationInput>;
  /** The spec that raises the code, from the repository root, when the example cannot be run. */
  readonly provenBy?: string;
}

/** What the reader runs, and on which files. */
export interface IExplanationInput {
  /** The command line, `stainlex` included. */
  readonly command: string;
  /** Each file's text by its path. */
  readonly files: Readonly<Record<string, string>>;
}
