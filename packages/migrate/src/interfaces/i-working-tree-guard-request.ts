import type { IImportPlan } from './i-import-plan.js';

/**
 * What the working-tree guard checks before an import changes any file (M19 design §3.3).
 */
export interface IWorkingTreeGuardRequest {
  /** The directory `init` or `migrate --write` runs in, absolute. */
  startDirectory: string;
  /** The plan about to be applied. */
  plan: IImportPlan;
  /** Whether `--allow-dirty` was passed. */
  isDirtyAllowed: boolean;
}
