/** One command that installs something a check needs. */
export interface IInstallStep {
  /** What the command is, for the message. */
  label: string;
  /** The executable. */
  command: string;
  /** Its arguments. */
  args: readonly string[];
  /** Its working directory. */
  cwd: string;
}
