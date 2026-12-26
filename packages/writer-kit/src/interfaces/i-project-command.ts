import type { ToolchainKind } from '../enums/toolchain-kind.enum.js';

/** One command a project check runs (M20 task 1553). The program is the toolchain itself. */
export interface IProjectCommand {
  /** The program: Node, or the project's package manager. */
  readonly toolchain: ToolchainKind;
  /** Its arguments, passed as an array so no shell quoting is involved. */
  readonly args: readonly string[];
  /** Variables set on top of stainlex's own environment. */
  readonly environment: Readonly<Record<string, string>>;
}
