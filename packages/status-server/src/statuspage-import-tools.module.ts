import { ImportStage } from './enums/import-stage.enum.js';
import type {
  IStatuspageImportToolOptions,
  IStatuspageImportTools,
} from './interfaces/i-statuspage-import-tools.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import {
  describeImportProgress,
  describeImportReport,
  describeImportResult,
} from './services/describe-import.function.js';
import { createStatuspageImport } from './statuspage-import.module.js';

/**
 * Builds what the command on the host imports with (F50, design appendix §C).
 *
 * @param options - the store of the open database, and what calls and keeps.
 * @param parts - the page's rules, the clock, the randomness and the secrets.
 * @returns the services, and what writes for a terminal what the screen shows.
 */
export function createStatuspageImportTools(
  { store, ...host }: IStatuspageImportToolOptions,
  { clock, random, secretSource, statusModule }: IStatusServerModuleParts,
): IStatuspageImportTools {
  const { previews, readings, standings, writer } = createStatuspageImport(store, {
    ...{ ...host, clock, random, secretSource },
    contents: statusModule.createContentServices(store),
  });
  return {
    ...{ previews, readings, writer },
    describeProgress: async (): Promise<string | null> => {
      const { importId, stage } = await standings.find();
      return stage === ImportStage.reading
        ? describeImportProgress(await standings.readProgress(importId))
        : null;
    },
    describeReport: describeImportReport,
    describeResult: describeImportResult,
  };
}
