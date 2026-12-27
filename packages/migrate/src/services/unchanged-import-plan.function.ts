import type { IImportPlan } from '../interfaces/i-import-plan.js';

/**
 * A plan that changes nothing, for an import whose findings say why.
 *
 * @param configPath - where `stainlex.yml` would be, absolute.
 * @returns the plan.
 */
export const toUnchangedPlan = (configPath: string): IImportPlan => ({
  configPath,
  configText: null,
  workspaceFile: null,
  workspaceFilePath: null,
  fileChanges: [],
  checklist: [],
});
