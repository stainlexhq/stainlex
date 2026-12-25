import type { ICliCommandGroup } from './i-cli-command-group.js';
import type { ICliCommandLeaf } from './i-cli-command-leaf.js';

/** Every command of the CLI, as its writer reads them (M10 task 794). */
export interface ICliCommandTree {
  /** The `$client` methods, which are commands at the root (UNCONFIRMED, U-1). */
  clientCommands: readonly ICliCommandLeaf[];
  /** The groups: each resource, then its sub-resources, in declaration order. */
  groups: readonly ICliCommandGroup[];
}
