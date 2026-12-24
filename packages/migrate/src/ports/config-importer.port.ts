import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';

/**
 * Imports one tool's project into `stainlex.yml` (M19 design §4.1, D187): finds the tool's markers,
 * then plans the config, the file changes and the checklist, without writing anything.
 *
 * @remarks
 * One adapter per source, `services/<source>.config-importer.ts`, registered in the one
 * `configImporters` list of `migrate.module.ts`. The shared pipeline detects, plans, merges, checks,
 * guards and applies, so an adapter only reads its source and converts. Every source item it cannot
 * map is an `Import/*` diagnostic, never dropped (P1).
 */
export interface IConfigImporter {
  /** The source this adapter imports. */
  readonly source: ImportSource;

  /**
   * Looks for the source's markers.
   *
   * @param request - where to look from.
   * @returns what was found, or `null` when the source is not there.
   * @remarks Synchronous file checks only: detection runs every adapter on every `init`, so it reads
   *   no file's contents beyond what identifies the source.
   */
  detect(request: IImportDetectRequest): IImportSourceMatch | null;

  /**
   * Reads the source and converts it into a plan.
   *
   * @param match - what `detect` found.
   * @param context - the user's choices.
   * @param collector - where every item that cannot map is reported, as an `Import/*` diagnostic.
   * @returns the plan; nothing is written.
   */
  plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan>;
}
