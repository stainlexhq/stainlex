/** One thing a release needs in the repository itself, which the release doctor checks (F39, M10 release review I5). */
export interface IRepositoryCheck {
  /** The shell command that succeeds when it is there. It holds no text of the config. */
  readonly test: string;
  /** What is missing and what to do, with nothing a double-quoted shell string expands. */
  readonly problem: string;
}
