import type { IStatusModule } from '@stainlex/status';
import { createStatusRunnersModule, DatabaseFileService } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import { StatusRestoreService } from './services/status-restore.service.js';

/**
 * Binds `status restore` (F50, design part 3 §16.2).
 *
 * @param options - the front end's clock.
 * @param statusModule - the rules of the page.
 * @param serverModule - builds what marks a restored database.
 * @returns the service. It is loaded only when the command runs, since it brings the adapters.
 */
export function createStatusRestoreService(
  { clock }: Pick<ICoreOptions, 'clock'>,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatusRestoreService {
  const runnersModule = createStatusRunnersModule();
  return new StatusRestoreService({
    statusModule,
    serverModule,
    openDatabase: (filePath) => runnersModule.openStatusDatabase(filePath),
    databaseFiles: new DatabaseFileService(),
    clock,
  });
}
