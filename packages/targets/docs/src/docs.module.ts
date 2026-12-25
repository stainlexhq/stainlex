import type { IDocsModule } from './interfaces/i-docs-module.js';
import { DocsWriter } from './services/docs.writer.js';

/**
 * Wires the target-docs package (F45, M20 task 1546): constructs the docs writer and hands it to the
 * composition root.
 *
 * @returns the docs writer. It is stateless between calls, so one instance serves the whole run.
 */
export function createDocsModule(): IDocsModule {
  return { docsWriter: new DocsWriter() };
}
