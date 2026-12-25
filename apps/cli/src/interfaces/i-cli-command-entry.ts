import type { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliOptionEffect } from './i-cli-option-effect.js';

/**
 * One registered `stainlex` command in its reference group, with the safety class of the command and of each of its
 * options (M11 design v2 §4, D211).
 */
export interface ICliCommandEntry {
  /** The full command path, space-joined and without the program name, for example `release status`. */
  readonly path: string;
  /**
   * What running the command can do, or `null` for a command that only groups subcommands (`release`, `monitor`)
   * and never runs anything itself.
   */
  readonly effect: CommandEffect | null;
  /** Why no agent may run the command, as the end of a sentence; set on every `unservable` command and no other. */
  readonly unservedReason?: string;
  /** One entry for every option the command registers, in registration order; empty for a group. */
  readonly optionEffects: readonly ICliOptionEffect[];
}
