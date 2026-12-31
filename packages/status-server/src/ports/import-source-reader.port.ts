import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { ISourceApiClientParts } from '../interfaces/i-source-api-client-parts.js';
import type { ISourceApi } from '../interfaces/i-source-api.js';

/**
 * Reads the accounts of one service that a page can be imported from (F50, task 1906).
 *
 * @remarks
 * It fills the staging table with the shapes that the rest of the import knows (`i-staged-documents.ts`), so what writes the page
 * never asks which service it is from. `ImportReaderService` has the lease, and begins and finishes the import around it.
 */
export interface IImportSourceReader {
  /** How the service is called. It says too which service this is. */
  readonly api: ISourceApi;

  /**
   * Finds out which pages a key opens.
   *
   * @param request - the key, and what stops the reading.
   * @returns every page of the account.
   * @throws {SourceUnreadableException} when the key is refused, or the service cannot be read.
   */
  listPages(
    request: Pick<ISourceApiClientParts, 'apiKey' | 'signal'>,
  ): Promise<readonly IAccountPage[]>;

  /**
   * Reads what of a page is not in the staging table yet. After a stop it is called again, and goes on from the rows that are there.
   *
   * @param run - the import, the page, and the client that asks.
   * @throws {SourceUnreadableException} when the service cannot be read. What was read stays.
   */
  readAccount(run: IImportRun): Promise<void>;
}
