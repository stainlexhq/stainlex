import type { IFernProject } from './i-fern-project.js';
import type { IFernSpecSource } from './i-fern-spec-source.js';
import type { IImportContext } from './i-import-context.js';

/**
 * What `FernConfigImporter` loads the spec from (M19 task 1517).
 */
export interface IFernSpecLoadRequest {
  /** The project read from the Fern config files. */
  project: IFernProject;
  /** The spec entry of the config file, which names the overrides and overlays; `undefined` when `--spec` replaced it. */
  specSource: IFernSpecSource | undefined;
  /** The spec to load, absolute and POSIX. */
  specPath: string;
  /** The user's choices. */
  context: IImportContext;
  /** The project root; transform reasons name files relative to it. */
  rootDirectory: string;
}
