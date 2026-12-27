import type { IDeprecationModel } from '@stainlex/sdk-model';

import type { ICliCommandLeaf } from './i-cli-command-leaf.js';

/** One resource's commands: a group at the root of the CLI (M10 design §3.1). */
export interface ICliCommandGroup {
  /** The group's name: the resource path in kebab case, joined with `:` (`accounts:card-programs`). */
  name: string;
  /**
   * The name of its file in `pkg/cmd`, without `.go`: the Go SDK's file name for the resource
   * (`accountcardprogram`), with a `_` suffix when the fixed runtime or an earlier
   * resource has a file of that name. Unique in the tree.
   */
  fileStem: string;
  /** The config names that reach the resource, from the top-level one down. */
  resourcePath: readonly string[];
  /** The resource's deprecation, or `null`. */
  deprecation: IDeprecationModel | null;
  /** Its commands, in declaration order; never empty. */
  leaves: readonly ICliCommandLeaf[];
}
