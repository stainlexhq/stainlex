/** The command of one call of the API, on one line for each kind of shell (F50, task 1743). */
export interface IApiCommandLines {
  /** For bash, zsh and other Unix shells. */
  readonly unix: string;
  /** For PowerShell, on Windows and elsewhere. */
  readonly powerShell: string;
}
