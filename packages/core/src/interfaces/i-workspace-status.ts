import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IRelativeWorkspace } from './i-relative-workspace.js';

/**
 * What `workspace status` reports: the workspace discovery finds, and what discovery found to say
 * about it (ruling M66).
 */
export interface IWorkspaceStatus {
  /** The discovered workspace, every path relative to its root. */
  workspace: IRelativeWorkspace;
  /**
   * The workspace root every path in `workspace` is relative to, absolute: the workspace file's
   * project directory, or the start directory when there is none. For a caller that resolves those
   * paths (the action's `preview` mode); the CLI's `workspace status` document does not print it.
   */
  rootDirectory: string;
  /**
   * Discovery's findings, in the collector's order, their paths relative to the root: for example
   * `Migration/LeftoverStainlessFile`, `Migration/HostedServiceKey`, or `Config/UndocumentedKey` for a
   * misplaced `generator_version`. No config is loaded, so `diagnostics.ignored` is not applied.
   */
  diagnostics: readonly IDiagnostic[];
}
