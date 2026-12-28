/**
 * Which programs a repository's own git configuration started, for the offline specs (M11 task 853).
 */
export interface IGitProgramLog {
  /** The names of the programs started since the last {@link clear}, sorted: `clean`, `fsmonitor`, `hook`, `smudge`. */
  read(): readonly string[];
  /** Forgets what started so far. */
  clear(): void;
}
