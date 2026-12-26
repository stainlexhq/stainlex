import type { IDocsModule } from './interfaces/i-docs-module.js';
import { DocsCheckFindingService } from './services/docs-check-finding.service.js';
import { DocsDependencyService } from './services/docs-dependency.service.js';
import { DocsInstallAdviceService } from './services/docs-install-advice.service.js';
import { DocsInstallRootService } from './services/docs-install-root.service.js';
import { DocsPackageManagerService } from './services/docs-package-manager.service.js';
import { DocsPageNameService } from './services/docs-page-name.service.js';
import { DocsRuntimeFileService } from './services/docs-runtime-file.service.js';
import { DocsScaffoldFileService } from './services/docs-scaffold-file.service.js';
import { DocsSiteCheckService } from './services/docs-site-check.service.js';
import { DocsSiteFileService } from './services/docs-site-file.service.js';
import { DocsWriter } from './services/docs.writer.js';
import { NpmInstallStateService } from './services/npm-install-state.service.js';

/**
 * Wires the target-docs package (F45, M20 tasks 1546 and 1552): constructs the docs writer and hands it
 * to the composition root.
 *
 * @returns the docs writer and the install advice. Both are stateless between calls, so one instance serves the
 *   whole run.
 */
export function createDocsModule(): IDocsModule {
  const docsInstallRootService = new DocsInstallRootService();
  const docsInstallAdviceService = new DocsInstallAdviceService(docsInstallRootService);
  return {
    docsInstallAdviceService,
    docsWriter: new DocsWriter({
      docsPageNameService: new DocsPageNameService(),
      docsRuntimeFileService: new DocsRuntimeFileService(),
      docsScaffoldFileService: new DocsScaffoldFileService(new DocsDependencyService()),
      docsSiteCheckService: new DocsSiteCheckService(
        new DocsPackageManagerService(docsInstallRootService),
        new NpmInstallStateService(),
        new DocsCheckFindingService(),
        docsInstallAdviceService,
      ),
      docsSiteFileService: new DocsSiteFileService(),
    }),
  };
}
