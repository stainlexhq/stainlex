import type { IPythonPageKindWriter } from './interfaces/i-python-page-kind-writer.js';
import { CursorIdPageWriter } from './services/cursor-id-page-writer.service.js';
import { CursorPageWriter } from './services/cursor-page-writer.service.js';
import { CursorUrlPageWriter } from './services/cursor-url-page-writer.service.js';
import { FakePageWriter } from './services/fake-page-writer.service.js';
import { OffsetPageWriter } from './services/offset-page-writer.service.js';
import { PageNumberPageWriter } from './services/page-number-page-writer.service.js';
import { PaginationSchemeService } from './services/pagination-scheme.service.js';
import type { PythonNamingService } from './services/python-naming.service.js';

/**
 * The pagination scheme reader with the page writer of each kind that has an observed page, wired
 * once here for the composition root and the specs.
 *
 * @param pythonNamingService - names the page classes and their fields.
 * @returns the service.
 */
export function createPaginationSchemeService(
  pythonNamingService: PythonNamingService,
): PaginationSchemeService {
  const pageKindWriters: readonly IPythonPageKindWriter[] = [
    new CursorPageWriter(),
    new CursorIdPageWriter(),
    new CursorUrlPageWriter(pythonNamingService),
    new PageNumberPageWriter(pythonNamingService),
    new OffsetPageWriter(pythonNamingService),
    new FakePageWriter(),
  ];
  return new PaginationSchemeService(
    pythonNamingService,
    new Map(pageKindWriters.map((pageKindWriter) => [pageKindWriter.kind, pageKindWriter])),
  );
}
