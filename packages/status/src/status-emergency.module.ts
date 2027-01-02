import type { IEmergencyParts } from './interfaces/i-emergency-parts.js';
import type { ISiteDocumentSource } from './interfaces/i-site-document-source.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import { ChangeRehearsalService } from './services/change-rehearsal.service.js';
import { EmergencyEventService } from './services/emergency-event.service.js';
import { EmergencyFileService } from './services/emergency-file.service.js';
import { EmergencyMergeService } from './services/emergency-merge.service.js';
import { EmergencyPublishService } from './services/emergency-publish.service.js';
import { EmergencyStandingService } from './services/emergency-standing.service.js';
import { EmergencyStartService } from './services/emergency-start.service.js';
import { IncidentImpactService } from './services/incident-impact.service.js';
import { LocalTimeService } from './services/local-time.service.js';
import { OverallStatusService } from './services/overall-status.service.js';
import { PublishContentionService } from './services/publish-contention.service.js';
import { PublishDeleteService } from './services/publish-delete.service.js';
import { PublishEditionService } from './services/publish-edition.service.js';
import { PublishManifestService } from './services/publish-manifest.service.js';
import { PublishNumberService } from './services/publish-number.service.js';
import { PublishPlanService } from './services/publish-plan.service.js';
import { PublishWriteService } from './services/publish-write.service.js';
import { SiteFiguresService } from './services/site-figures.service.js';
import { StoreSweepService } from './services/store-sweep.service.js';
import { UptimeService } from './services/uptime.service.js';
import { UptimeDayService } from './services/uptime-day.service.js';

/**
 * Builds what adds the files of `emergency/` to the published model (F50, design part 1 §5.4).
 *
 * @param parts - the clock.
 * @returns the merge, which reads and writes nothing.
 */
export function createEmergencyMerge({
  clock,
}: Pick<IStatusModuleParts, 'clock'>): EmergencyMergeService {
  return new EmergencyMergeService(
    new EmergencyEventService(),
    new EmergencyStandingService(new IncidentImpactService()),
    new SiteFiguresService(new OverallStatusService(), new UptimeDayService(), new UptimeService()),
    new LocalTimeService(clock),
  );
}

/**
 * Builds what works out a change of a page that the admin keeps (F50, design appendix §C).
 *
 * @param generator - the version of stainlex.
 * @param parts - the clock and the randomness.
 * @returns the service, which reads and writes nothing.
 */
export function createChangeRehearsal(
  generator: string,
  { clock, random }: IStatusModuleParts,
): ChangeRehearsalService {
  return new ChangeRehearsalService(createEmergencyMerge({ clock }), clock, random, generator);
}

/**
 * Builds what writes to the page without the admin (F50, design part 1 §5.4).
 *
 * @param emergency - the public store, the compiled schemas and the settings.
 * @param documentSource - draws the files.
 * @param parts - the clock and the randomness.
 * @returns the writer.
 */
export function createEmergencyPublisher(
  { settings, target, validators }: IEmergencyParts,
  documentSource: ISiteDocumentSource,
  { clock, random }: IStatusModuleParts,
): EmergencyPublishService {
  const { generator } = settings;
  const manifests = new PublishManifestService(target, clock);
  const writes = new PublishWriteService(target);
  const plans = new PublishPlanService(documentSource, generator);
  const deletes = new PublishDeleteService(target, clock, new StoreSweepService(clock));
  const numbers = new PublishNumberService(target, clock);
  const files = new EmergencyFileService(
    target,
    validators.emergencyFile,
    { clock, random },
    generator,
  );
  const reads = { manifests, writes, files };
  const services = {
    ...{ files, plans, writes, deletes },
    starts: new EmergencyStartService(target, reads, clock, validators.siteModel),
    merges: createEmergencyMerge({ clock }),
    editions: new PublishEditionService({ plans, writes, deletes, manifests, numbers }),
    contention: new PublishContentionService(),
  };
  return new EmergencyPublishService(services, clock, settings);
}
