import type { RestoreCatchUpService } from '@stainlex/status';

import type { PublishReportService } from '../services/publish-report.service.js';

/** What comes before a pass of a page that was not restored. */
export const noRestore: Pick<RestoreCatchUpService, 'drainReports' | 'prepare'> = {
  prepare: () => Promise.resolve(true),
  drainReports: () => [],
};

/** Takes what a pass has found, and tells nobody. */
export const silentReports: Pick<PublishReportService, 'note' | 'tellFindings'> = {
  note: () => undefined,
  tellFindings: () => Promise.resolve(),
};
