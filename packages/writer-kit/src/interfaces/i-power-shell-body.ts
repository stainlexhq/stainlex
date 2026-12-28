/** What a PowerShell snippet sends its body with (F36, M20 task 1571). */
export interface IPowerShellBody {
  /** The statement that builds the body before the call; none for a file sent as it is. */
  statements: readonly string[];
  /** The parameters of `Invoke-RestMethod` that send it, each with its value. */
  parameters: readonly string[];
}
