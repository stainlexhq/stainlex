import type { IStatusContentServices } from '@stainlex/status';

import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { IImportScreenParts } from './interfaces/i-import-screen.js';
import type { Route } from './interfaces/i-route.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { AdminFormService } from './services/admin-form.service.js';
import { ImportPreviewContentService } from './services/import-preview-content.service.js';
import { ImportProgressContentService } from './services/import-progress-content.service.js';
import { ImportResultContentService } from './services/import-result-content.service.js';
import { ImportRunService } from './services/import-run.service.js';
import { ImportScreenService } from './services/import-screen.service.js';
import { ImportStartContentService } from './services/import-start-content.service.js';
import { ImportStartScreenService } from './services/import-start-screen.service.js';
import { createStatusImport } from './status-import.module.js';

/** What the screen of the import takes from the other screens. */
interface IImportScreenTools extends Pick<IImportScreenParts, 'pages' | 'shell'> {
  readonly content: IStatusContentServices;
  readonly forms: AdminFormService;
}

/**
 * Builds the screen of the import (F50, design appendix §D, screen 11), and goes on with an import that a stop has cut off while it was
 * written. That comes before the host begins to publish.
 *
 * @param options - what the host sets.
 * @param tools - what every screen is drawn with.
 * @param parts - the clock, the randomness and the secrets.
 * @returns its lines for the route table.
 */
export async function createImportRoutes(
  options: IAdminHandlerOptions,
  { content, forms, pages, shell }: IImportScreenTools,
  { clock, random, secretSource }: IStatusServerModuleParts,
): Promise<readonly Route[]> {
  const { guardedFetch, httpRequester, publicUrl, publishTarget, reportFailure, store } = options;
  const { reader } = store;
  const importer = createStatusImport(store, {
    ...{ httpRequester, guardedFetch, publishTarget, reportFailure },
    ...{ contents: content, clock, random, secretSource },
  });
  const runs = new ImportRunService({
    ...{ importer, reader, clock, reportFailure },
    runInBackground: options.runInBackground ?? ((work): void => void work()),
    stopSignal: options.stopSignal ?? new AbortController().signal,
  });
  await runs.goOnAfterStart();
  return new ImportScreenService({
    ...{ importer, runs, reader, clock, pages, shell },
    starts: new ImportStartScreenService(new ImportStartContentService(forms)),
    progresses: new ImportProgressContentService(forms),
    previews: new ImportPreviewContentService(forms),
    results: new ImportResultContentService(forms, publicUrl),
  }).buildRoutes();
}
