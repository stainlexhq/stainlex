import type { ISpeakeasyProject } from './i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from './i-speakeasy-target-choice.js';

/**
 * What the Speakeasy importer loads a spec and its overlays for.
 */
export interface ISpeakeasyOverlayLoadRequest {
  /** The files read. */
  project: ISpeakeasyProject;
  /** The target the import is for. */
  choice: ISpeakeasyTargetChoice;
  /** The project directory, absolute. */
  projectDirectory: string;
  /** The spec's path, absolute. */
  specPath: string;
}
