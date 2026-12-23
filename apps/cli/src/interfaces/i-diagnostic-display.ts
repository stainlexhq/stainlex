/**
 * How the pretty output shows diagnostics: the flags that change what each one prints.
 */
export interface IDiagnosticDisplay {
  /** `--debug`: print each diagnostic's `detail` under its message. */
  isDetailShown: boolean;
  /** `--verbose`: list every Note, instead of one line per Note code with a count. */
  isVerbose: boolean;
}
