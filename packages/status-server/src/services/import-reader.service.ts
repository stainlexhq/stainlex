import { type IStatusStore, LeaseName } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import type { IImportReading, IImportRequest, IImportRun } from '../interfaces/i-import-reading.js';
import type { ISourceApiClientParts } from '../interfaces/i-source-api-client-parts.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';
import type { ImportStagingService } from './import-staging.service.js';
import { SourceApiClient } from './source-api-client.service.js';
import { requireSourceReader } from './source-reader.function.js';

/**
 * Reads a whole account into the staging table, slowly (F50, design part 3 §13). The reader of its service knows what to ask.
 *
 * @remarks
 * It changes nothing that anybody sees. At most a hundred rows are in memory at a time. A stop at any moment, a crash included,
 * costs at most the request that was under way: the next reading of the same page goes on from there. A list that was read more than an
 * hour before is read again, since what it had may have changed. A lease keeps two readings apart. Every list is read until an empty page:
 * one that gives the same rows twice in a row, in any order, or more pages than any account has, stops the reading.
 */
export class ImportReaderService {
  /**
   * @param leases - keeps imports apart.
   * @param staging - keeps what was read.
   * @param sources - one reader for each service.
   * @param clientParts - what calls the service.
   */
  constructor(
    private readonly leases: IStatusStore['leases'],
    private readonly staging: ImportStagingService,
    private readonly sources: readonly IImportSourceReader[],
    private readonly clientParts: Pick<ISourceApiClientParts, 'clock' | 'httpRequester' | 'pause'>,
  ) {}

  /**
   * Reads what of an account is not read yet. `finishedKeptMs` says when to read it afresh.
   *
   * @param request - the service, the page, the key and what stops the reading.
   * @returns the import, and whether everything is read.
   * @throws {ImportUnderWayException} when another import runs.
   * @throws {SourceUnreadableException} when the service cannot be read. What was read stays.
   */
  async read(request: IImportRequest): Promise<IImportReading> {
    const { apiKey, finishedKeptMs, pageId, signal, source } = request;
    const reader = requireSourceReader(this.sources, source);
    const lease = await this.leases.take(LeaseName.import);
    if (lease === null) throw new ImportUnderWayException();
    try {
      const importId = await this.staging.open(pageId, source, finishedKeptMs);
      await this.forgetOld(importId, pageId);
      const beforeRequest = async (): Promise<void> => {
        if (!(await this.leases.renew(lease))) throw new ImportUnderWayException();
      };
      const client = new SourceApiClient({
        ...{ ...this.clientParts, api: reader.api, apiKey, signal, beforeRequest },
      });
      const run = { importId, pageId, client };
      return { importId, isComplete: await this.readRest(reader, run, signal) };
    } finally {
      await this.leases.giveUp(lease);
    }
  }

  /** Forgets what a stopped reading had read long ago. One that is finished stays as it is: the caller has said how old it may be. */
  private async forgetOld(importId: string, pageId: string): Promise<void> {
    const start = await this.staging.find(importId, ImportItemKind.import, pageId);
    if (start?.state === ImportItemState.read) return;
    const nowMs = this.clientParts.clock.now().getTime();
    await this.staging.forgetOld(importId, nowMs - importRules.staleAfterMs);
  }

  /** Reads everything that waits. @returns whether nothing is left. */
  private async readRest(
    reader: IImportSourceReader,
    run: IImportRun,
    signal: AbortSignal,
  ): Promise<boolean> {
    try {
      await reader.readAccount(run);
      await this.staging.finish(run.importId);
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      throw error;
    }
  }
}
