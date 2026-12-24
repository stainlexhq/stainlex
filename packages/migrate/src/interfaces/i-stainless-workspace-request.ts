import type { IStainlessWorkspaceSource } from './i-stainless-workspace-source.js';

/**
 * What planning a Stainless import's workspace file reads (M19 design appendix §5.2, C3–C5).
 */
export interface IStainlessWorkspaceRequest {
  /** The Stainless workspace file read, or `null` when the project has none. */
  workspace: IStainlessWorkspaceSource | null;
  /** The directory the import runs in, absolute. */
  startDirectory: string;
  /** Where the config discovery must find ends up, absolute. */
  configPath: string;
  /**
   * Whether a new pointer may be written when there is no Stainless workspace file and discovery
   * would not find the config. `false` for several per-project configs, which, as with Stainless,
   * need the user to name one (C2).
   */
  isPointerWanted: boolean;
}
