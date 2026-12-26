import type { DocsInstallAdviceService } from '../services/docs-install-advice.service.js';
import type { DocsWriter } from '../services/docs.writer.js';

/**
 * The services the target-docs package wires up, handed to the composition root.
 */
export interface IDocsModule {
  /** The `docs` target writer, to register with the target writer registry. */
  docsWriter: DocsWriter;
  /** Explains missing packages of a site, for `stainlex docs`. */
  docsInstallAdviceService: DocsInstallAdviceService;
}
