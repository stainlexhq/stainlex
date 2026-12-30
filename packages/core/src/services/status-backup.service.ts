import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { StatusPageMissingException } from '@stainlex/status';
import type { IMadeBackup } from '@stainlex/status-server';

import { StatusStoreRefusedException } from '../exceptions/status-store-refused.exception.js';
import type { IStatusBackupParts } from '../interfaces/i-status-backup-parts.js';
import type { IStatusBackupRequest } from '../interfaces/i-status-backup-request.js';

/** Makes one backup by hand (F50, design part 3 §16.2). A running server may be making one at the same time; both count. */
export class StatusBackupService {
  /** @param parts - the modules and the adapters. */
  constructor(private readonly parts: IStatusBackupParts) {}

  /**
   * Copies the database to the private store.
   *
   * @param request - which database, and where to.
   * @returns the backup and what became of the older ones.
   * @throws {StatusStoreRefusedException} when the store has half a key.
   * @throws {StatusPageMissingException} before the set-up.
   */
  async backUp({
    databasePath,
    directory,
    storeAddress,
  }: IStatusBackupRequest): Promise<IMadeBackup> {
    const { openBackupStore, openDatabase, serverModule, statusModule, storeCredentialsService } =
      this.parts;
    const fault = storeCredentialsService.checkCredentials('backup', storeAddress);
    if (fault?.severity === DiagnosticSeverity.error) throw new StatusStoreRefusedException(fault);
    const files = openBackupStore(storeAddress, directory);
    const database = await openDatabase(databasePath);
    try {
      const { reader } = statusModule.createStore(database);
      const [page] = await reader.readAll<IPageIdRow>({
        sql: 'SELECT id FROM page ORDER BY id LIMIT 1',
        values: [],
      });
      if (page === undefined) throw new StatusPageMissingException();
      const backups = serverModule.createBackupService({
        files,
        useCopy: (use) => database.useCopy(use),
      });
      return await backups.backUp(page.id);
    } finally {
      database.close();
    }
  }
}

/** Which page this is. */
interface IPageIdRow {
  id: string;
}
