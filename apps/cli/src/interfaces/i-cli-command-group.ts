import type { ICliCommandEntry } from './i-cli-command-entry.js';

/**
 * One group of `stainlex` commands in the CLI reference, a step of the workflow, and a toolset of `stainlex mcp`
 * (M11 design v2 §4).
 */
export interface ICliCommandGroup {
  /** The group's name as the reference prints it, for example `Get started`. */
  name: string;
  /** Where the group comes in the reference, from 1. */
  order: number;
  /** Its commands with their effects, in the order the reference lists them. */
  commands: readonly ICliCommandEntry[];
}
