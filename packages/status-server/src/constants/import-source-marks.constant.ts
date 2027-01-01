import { ImportSource } from '../enums/import-source.enum.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import { instatusLogo } from './instatus-logo.constant.js';
import { statuspageLogo } from './statuspage-logo.constant.js';

/**
 * The mark of each service that is shown beside its name.
 *
 * @remarks
 * The terms of Instatus ask for a permission that we do not have. The maintainer decided on 2027-01-01 to show its mark all the same, only
 * to say which service is meant: `packages/status-server/logos/NOTICE`. Without its line here, its name stands alone.
 */
export const importSourceMarks: ReadonlyMap<ImportSource, SafeHtml> = new Map([
  [ImportSource.statuspage, statuspageLogo],
  [ImportSource.instatus, instatusLogo],
]);
