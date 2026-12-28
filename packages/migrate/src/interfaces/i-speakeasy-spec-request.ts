import type { IImportContext } from './i-import-context.js';
import type { ISpeakeasyProject } from './i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from './i-speakeasy-target-choice.js';

/**
 * What `SpeakeasyWorkflowMappingService` resolves the spec of: one chosen target.
 */
export interface ISpeakeasySpecRequest {
  /** The files read. */
  project: ISpeakeasyProject;
  /** The target the import is for. */
  choice: ISpeakeasyTargetChoice;
  /** The user's choices; `--spec` replaces the source's own location. */
  context: IImportContext;
  /** The project directory, absolute; locations are relative to it. */
  projectDirectory: string;
}
