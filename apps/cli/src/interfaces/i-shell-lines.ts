/** One command line, written for a person to paste (F50, design appendix §C). The two are often the same. */
export interface IShellLines {
  /** For `sh`, Bash and Zsh. */
  unixShell: string;
  /** For PowerShell. */
  powerShell: string;
}
