import type { CommandEffect } from '../enums/command-effect.enum.js';

/**
 * The safety class of one option of a `stainlex` command, or of one global flag (M11 design v2 §4, D211).
 *
 * @remarks
 * Every registered option has exactly one of these; an option without one is unservable, and
 * `cli-reference.spec.ts` fails on it.
 */
export interface ICliOptionEffect {
  /** The option's long flag as commander registers it, for example `--offline` or `--no-excerpts`. */
  readonly long: string;
  /** What passing the option can do, on top of the command's own effect. */
  readonly effect: CommandEffect;
  /**
   * What leaving the option out does, when that reaches further than passing it, or `null`. `build`'s `--offline` is
   * `remote` here: without it, a cold cache downloads toolchains. Below that level `stainlex mcp` forces the option on
   * every call instead of serving it.
   */
  readonly omittedEffect: CommandEffect | null;
}
