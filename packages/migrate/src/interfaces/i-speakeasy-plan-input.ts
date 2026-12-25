import type { IJsonObject } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';

import type { IImportContext } from './i-import-context.js';
import type { ISpeakeasyProject } from './i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from './i-speakeasy-target-choice.js';
import type { ISpeakeasyTargetFiles } from './i-speakeasy-target-files.js';

/**
 * What the Speakeasy importer has settled before it maps: the project, the target, the spec it
 * loaded and the files of the target's own directory.
 */
export interface ISpeakeasyPlanInput {
  /** The project directory, absolute. */
  root: string;
  /** The files read. */
  project: ISpeakeasyProject;
  /** The target the import is for. */
  choice: ISpeakeasyTargetChoice;
  /** The user's choices. */
  context: IImportContext;
  /** The spec's path, absolute. */
  specPath: string;
  /** The spec, loaded with the transforms applied. */
  spec: ISpecDocument;
  /** The `openapi.transforms` entries the overlays gave. */
  transforms: readonly IJsonObject[];
  /** The target's own `gen.yaml`, `gen.lock` and `.genignore`. */
  files: ISpeakeasyTargetFiles;
}
