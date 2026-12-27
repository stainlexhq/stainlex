import type { IWorkspace } from '@stainlex/config';

/**
 * A project an import planned and has not written (M19 design §3.2), for a run that must judge it as
 * if it were there.
 */
export interface IPlannedProject {
  /** The workspace discovery will find once the plan is applied. */
  workspace: IWorkspace;
  /** The planned config's text, read in place of the file at the workspace's `configPath`. */
  configText: string;
}
