import { describePeopleGap } from './constants/instatus-people-rules.constant.js';
import { ImportStage } from './enums/import-stage.enum.js';
import type {
  IStatusImportToolOptions,
  IStatusImportTools,
} from './interfaces/i-status-import-tools.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import {
  describeImportProgress,
  describeImportReport,
  describeImportResult,
} from './services/describe-import.function.js';
import { createStatusImport } from './status-import.module.js';

/**
 * Builds what the command on the host imports with (F50, design appendix §C).
 *
 * @param options - the store of the open database, and what calls and keeps.
 * @param parts - the page's rules, the clock, the randomness and the secrets.
 * @returns the services, and what writes for a terminal what the screen shows.
 */
export function createStatusImportTools(
  { store, ...host }: IStatusImportToolOptions,
  { clock, random, secretSource, statusModule }: IStatusServerModuleParts,
): IStatusImportTools {
  const { previews, readings, standings, writer } = createStatusImport(store, {
    ...{ ...host, clock, random, secretSource },
    contents: statusModule.createContentServices(store),
  });
  return {
    ...{ previews, readings, writer },
    describeProgress: async (): Promise<string | null> => {
      const { importId, source, stage } = await standings.find();
      return stage === ImportStage.reading
        ? describeImportProgress(await standings.readProgress(importId), source)
        : null;
    },
    describePeopleGap: async (): Promise<string | null> => {
      const { importId, stage } = await standings.find();
      if (stage !== ImportStage.reading) return null;
      const { peopleGap } = await standings.readProgress(importId);
      if (peopleGap === null) return null;
      const { text, title } = describePeopleGap(peopleGap);
      return `${title} ${text}`;
    },
    describeReport: describeImportReport,
    describeResult: describeImportResult,
  };
}
