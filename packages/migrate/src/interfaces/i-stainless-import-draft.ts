import type { IStainlessConfigMove } from './i-stainless-config-move.js';
import type { IStainlessWorkspacePlan } from './i-stainless-workspace-plan.js';

/**
 * A Stainless import worked out, before it becomes an `IImportPlan` (M19 design appendix §5.2).
 */
export interface IStainlessImportDraft {
  /** The config discovery finds after the import, absolute. */
  configPath: string;
  /** Every Stainless-named config's rename and rewrite, the discovered one included. */
  moves: readonly IStainlessConfigMove[];
  /** The workspace file written, or `null`. */
  workspacePlan: IStainlessWorkspacePlan | null;
  /** The Stainless workspace files the import removes, absolute. */
  supersededWorkspacePaths: readonly string[];
  /** The imported configs, when there are several and nothing names one (C2); empty otherwise. */
  unnamedConfigPaths: readonly string[];
}
