/**
 * The shell an import's undo commands are written for (M19 design §3.3).
 */
export enum UndoShellKind {
  /** `sh`, `bash`, `zsh`, and Git Bash on Windows. */
  posix = 'posix',
  /** Windows PowerShell 5.1 and PowerShell 7. */
  powershell = 'powershell',
}
