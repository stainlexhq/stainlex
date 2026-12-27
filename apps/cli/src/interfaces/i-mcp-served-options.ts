import type { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliOptionDoc } from './i-cli-option-doc.js';

/**
 * How an access level splits one list of options, a command's own or the global flags (M11 design v2 §3, §4).
 */
export interface IMcpServedOptions {
  /** The options an agent may pass, in registration order: each becomes a property of the tool's input. */
  readonly exposed: readonly ICliOptionDoc[];
  /** The effects of passing the exposed options. */
  readonly exposedEffects: readonly CommandEffect[];
  /** The long flags appended to every call, because leaving them out would reach above the level. */
  readonly forced: readonly string[];
  /**
   * The effects the command keeps because of a hidden option: what leaving it out does, when it cannot be forced,
   * and what passing it does, when the command refuses to run without it.
   */
  readonly unavoidableEffects: readonly CommandEffect[];
}
