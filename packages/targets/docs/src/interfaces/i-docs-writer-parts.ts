import type { DocsPageNameService } from '../services/docs-page-name.service.js';
import type { DocsRuntimeFileService } from '../services/docs-runtime-file.service.js';
import type { DocsScaffoldFileService } from '../services/docs-scaffold-file.service.js';
import type { DocsSiteCheckService } from '../services/docs-site-check.service.js';
import type { DocsSiteFileService } from '../services/docs-site-file.service.js';

/** The services the docs writer puts a site together with. */
export interface IDocsWriterParts {
  /** Finds the names no page can be served under. */
  docsPageNameService: DocsPageNameService;
  /** Copies the runtime. */
  docsRuntimeFileService: DocsRuntimeFileService;
  /** Writes the scaffold. */
  docsScaffoldFileService: DocsScaffoldFileService;
  /** Checks the site after a build. */
  docsSiteCheckService: DocsSiteCheckService;
  /** Writes `sdk.json` and the folder's README. */
  docsSiteFileService: DocsSiteFileService;
}
