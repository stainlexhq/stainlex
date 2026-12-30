import { removeTrailingSlashes } from '@stainlex/status';

import type { Route } from './interfaces/i-route.js';
import type { AdminPageService } from './services/admin-page.service.js';
import { ApiCallContentService } from './services/api-call-content.service.js';
import { buildApiDocument } from './services/api-document.function.js';
import { ApiOverviewContentService } from './services/api-overview-content.service.js';
import { ApiScreenService } from './services/api-screen.service.js';

/**
 * Builds the screen "API" and the document it is drawn from (F50, D264).
 *
 * @param pages - reads the status page, and answers with a screen.
 * @param adminUrl - `adminUrl` of `status.yml`, where the API answers.
 * @returns their lines for the route table.
 */
export function createApiScreenRoutes(pages: AdminPageService, adminUrl: string): readonly Route[] {
  const document = buildApiDocument();
  const address = removeTrailingSlashes(adminUrl);
  return new ApiScreenService(document, pages, {
    overview: new ApiOverviewContentService(document, address),
    calls: new ApiCallContentService(document, address),
  }).buildRoutes();
}
