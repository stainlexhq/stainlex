import type { ICliArgumentDoc } from './i-cli-argument-doc.js';
import type { ICliOptionDoc } from './i-cli-option-doc.js';

/**
 * One documented `stainlex` command, read from the commander program the CLI builds.
 */
export interface ICliCommandDoc {
  /** The full command path, space-joined and without the program name, for example `monitor import runscope`. */
  path: string;
  /** The one line `--help` lists and the reference tables show. */
  summary: string;
  /**
   * What the command does and when to use it: the lead paragraph of its reference page, and the start of its
   * `stainlex mcp` tool's description. Markdown.
   */
  description: string;
  /** The command's positional arguments, in order. */
  arguments: readonly ICliArgumentDoc[];
  /** The command's own options, in registration order, without the global flags and `--help`. */
  options: readonly ICliOptionDoc[];
  /** The full paths of its direct subcommands, in registration order. */
  subcommands: readonly string[];
}
