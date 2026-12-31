import type { IRestoreCatchUpParts } from './interfaces/i-restore-catch-up-parts.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { ComponentHistoryService } from './services/component-history.service.js';
import { ComponentStatusService } from './services/component-status.service.js';
import { EmergencyStandingService } from './services/emergency-standing.service.js';
import { IncidentImpactService } from './services/incident-impact.service.js';
import { IncidentRecordService } from './services/incident-record.service.js';
import { PageSettingsService } from './services/page-settings.service.js';
import { PublishManifestService } from './services/publish-manifest.service.js';
import { RestoreCatchUpService } from './services/restore-catch-up.service.js';
import { RestoreFindingService } from './services/restore-finding.service.js';
import { TakeBackRecordService } from './services/take-back-record.service.js';
import { TakeBackService } from './services/take-back.service.js';

/**
 * Builds what catches a restored database up with the public page (F50, design part 3 §16.2).
 *
 * @param catchUp - the database, the public store, which is only read, and the compiled schema.
 * @param parts - the clock and the randomness.
 * @returns the service, which costs one read of the database for a page that was not restored.
 */
export function createRestoreCatchUp(
  catchUp: IRestoreCatchUpParts,
  { clock, random }: IStatusModuleParts,
): RestoreCatchUpService {
  const { store, target } = catchUp;
  const impacts = new IncidentImpactService();
  const statuses = new ComponentStatusService(random);
  const history = new ComponentHistoryService(random);
  const records = new IncidentRecordService(impacts, history, statuses);
  const pageSettings = new PageSettingsService(store, statuses, random);
  const componentRecords = new TakeBackRecordService(
    new EmergencyStandingService(impacts),
    history,
    statuses,
  );
  const services = {
    manifests: new PublishManifestService(target, clock),
    takeBacks: new TakeBackService(
      store,
      { records, statuses, pageSettings, componentRecords },
      random,
    ),
    findings: new RestoreFindingService(store.reader),
  };
  return new RestoreCatchUpService(catchUp, services, clock);
}
