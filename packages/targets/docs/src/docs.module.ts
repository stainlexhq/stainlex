import type { IDocsModule } from './interfaces/i-docs-module.js';
import { DocsDependencyService } from './services/docs-dependency.service.js';
import { DocsPageNameService } from './services/docs-page-name.service.js';
import { DocsRuntimeFileService } from './services/docs-runtime-file.service.js';
import { DocsScaffoldFileService } from './services/docs-scaffold-file.service.js';
import { DocsSiteFileService } from './services/docs-site-file.service.js';
import { DocsWriter } from './services/docs.writer.js';

/**
 * Wires the target-docs package (F45, M20 tasks 1546 and 1552): constructs the docs writer and hands it
 * to the composition root.
 *
 * @returns the docs writer. It is stateless between calls, so one instance serves the whole run.
 */
export function createDocsModule(): IDocsModule {
  return {
    docsWriter: new DocsWriter({
      docsPageNameService: new DocsPageNameService(),
      docsRuntimeFileService: new DocsRuntimeFileService(),
      docsScaffoldFileService: new DocsScaffoldFileService(new DocsDependencyService()),
      docsSiteFileService: new DocsSiteFileService(),
    }),
  };
}
