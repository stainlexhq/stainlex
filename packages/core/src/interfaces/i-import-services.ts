import type { InitImportService } from '../services/init-import.service.js';
import type { StainlessProjectService } from '../services/stainless-project.service.js';

/**
 * The two services `init` and `migrate` import a project through, built once and shared (D183).
 */
export interface IImportServices {
  /** Plans and applies an import. */
  initImportService: InitImportService;
  /** Finds a Stainless project outside the start directory. */
  stainlessProjectService: StainlessProjectService;
}
