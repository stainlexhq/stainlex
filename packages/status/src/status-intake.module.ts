import type { IPublishPassParts } from './interfaces/i-publish-pass-parts.js';
import type { IPublishPassServices } from './interfaces/i-publish-pass-services.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { ComponentHistoryService } from './services/component-history.service.js';
import { ComponentStatusService } from './services/component-status.service.js';
import { EmergencyChangeService } from './services/emergency-change.service.js';
import { EmergencyEventService } from './services/emergency-event.service.js';
import { EmergencyFileService } from './services/emergency-file.service.js';
import { EmergencyIntakeService } from './services/emergency-intake.service.js';
import { IncidentImpactService } from './services/incident-impact.service.js';
import { IncidentRecordService } from './services/incident-record.service.js';

/**
 * Builds what takes the changes made without the admin into the database (F50, design part 1 §5.4).
 *
 * @param pass - the database, the public store, and what tells whether a file is one.
 * @param parts - the clock and the randomness.
 * @returns the intake; for a pass that must not write to the database, one that does nothing.
 */
export function createEmergencyIntake(
  { isEmergencyFile, settings, store, target }: IPublishPassParts,
  parts: IStatusModuleParts,
): IPublishPassServices['intakes'] {
  if (isEmergencyFile === null) {
    return { takeIn: () => Promise.resolve(), drainReports: () => [] };
  }
  const { clock, random } = parts;
  const files = new EmergencyFileService(target, isEmergencyFile, parts, settings.generator);
  const history = new ComponentHistoryService(random);
  const statuses = new ComponentStatusService(random);
  const changes = new EmergencyChangeService(store, {
    ...{ history, statuses, emergencyEvents: new EmergencyEventService() },
    records: new IncidentRecordService(new IncidentImpactService(), history, statuses),
  });
  return new EmergencyIntakeService(store, files, changes, clock);
}
