import type { IJsonObject } from '@stainlex/config';

import type { ISpeakeasyProject } from './i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from './i-speakeasy-target-choice.js';

/**
 * What `SpeakeasyOverlayService` translates the overlays of.
 */
export interface ISpeakeasyOverlayRequest {
  /** The files read. */
  project: ISpeakeasyProject;
  /** The target the import is for. */
  choice: ISpeakeasyTargetChoice;
  /** The directory holding `.speakeasy/`, absolute. */
  projectDirectory: string;
  /** The spec's data as loaded, before any transform: an `update` target is judged against it. */
  spec: IJsonObject;
}
