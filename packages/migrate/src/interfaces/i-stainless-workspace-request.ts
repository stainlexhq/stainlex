import type { IStainlessWorkspaceSource } from './i-stainless-workspace-source.js';

/**
 * What planning a Stainless import's workspace file reads (M19 design appendix §5.2, C3–C5).
 */
export interface IStainlessWorkspaceRequest {
  /**
   * The workspace file to rewrite: a Stainless one, which moves, or the project's own
   * `.stainlex/workspace.json`, rewritten in place; `null` when none is rewritten.
   */
  workspace: IStainlessWorkspaceSource | null;
  /** The directory the import runs in, absolute. */
  startDirectory: string;
  /** Where the config discovery must find ends up, absolute. */
  configPath: string;
  /** That config's text after the import, whose targets the file gives output paths. */
  configText: string;
  /**
   * Whether a new pointer may be written when there is no Stainless workspace file and discovery
   * would not find the config. `false` for several per-project configs, which, as with Stainless,
   * need the user to name one (C2).
   */
  isPointerWanted: boolean;
}
