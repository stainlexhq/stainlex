import { ImportSource } from '../enums/import-source.enum.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import { statuspageLogo } from './statuspage-logo.constant.js';

/**
 * The mark of each service that may be shown beside its name.
 *
 * @remarks
 * Instatus has none here on purpose: its terms want its permission for any use of its logo but the badges of its own product
 * (https://instatus.com/policies/terms, 8.2, read on 2026-12-31). Its name stands alone.
 */
export const importSourceMarks: ReadonlyMap<ImportSource, SafeHtml> = new Map([
  [ImportSource.statuspage, statuspageLogo],
]);
