import type { ICliCommandLeaf } from './i-cli-command-leaf.js';
import type { ICliFlag } from './i-cli-flag.js';

/** What one command's Go code is written from. */
export interface ICliCommandSource {
  /** The command. */
  leaf: ICliCommandLeaf;
  /** Its request flags. */
  flags: readonly ICliFlag[];
  /** The config names that reach its resource; empty for a `$client` method. */
  resourcePath: readonly string[];
  /** The command as the user types it after the binary's name: `accounts list`. */
  typedCommand: string;
}
