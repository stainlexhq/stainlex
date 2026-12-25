import type { DocsRuntimeFileService } from '../services/docs-runtime-file.service.js';
import type { DocsScaffoldFileService } from '../services/docs-scaffold-file.service.js';
import type { DocsSiteFileService } from '../services/docs-site-file.service.js';

/** The services the docs writer puts a site together with. */
export interface IDocsWriterParts {
  /** Copies the runtime. */
  docsRuntimeFileService: DocsRuntimeFileService;
  /** Writes the scaffold. */
  docsScaffoldFileService: DocsScaffoldFileService;
  /** Writes `sdk.json` and the folder's README. */
  docsSiteFileService: DocsSiteFileService;
}
