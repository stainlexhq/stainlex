import type { IStatusContentServices } from './interfaces/i-status-content-services.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import { ChangeLogService } from './services/change-log.service.js';
import { ComponentService } from './services/component.service.js';
import { ComponentCheckService } from './services/component-check.service.js';
import { ComponentDayImportService } from './services/component-day-import.service.js';
import { ComponentGroupService } from './services/component-group.service.js';
import { ComponentHistoryService } from './services/component-history.service.js';
import { ComponentImportService } from './services/component-import.service.js';
import { ComponentOrderService } from './services/component-order.service.js';
import { ComponentStartDateService } from './services/component-start-date.service.js';
import { ComponentStatusService } from './services/component-status.service.js';
import { DowntimeService } from './services/downtime.service.js';
import { DowntimeOverlapService } from './services/downtime-overlap.service.js';
import { EmergencyConflictService } from './services/emergency-conflict.service.js';
import { EventImportService } from './services/event-import.service.js';
import { EventReadService } from './services/event-read.service.js';
import { ImportMergeService } from './services/import-merge.service.js';
import { ImportedRowService } from './services/imported-row.service.js';
import { IncidentService } from './services/incident.service.js';
import { IncidentCheckReadingService } from './services/incident-check-reading.service.js';
import { IncidentImpactService } from './services/incident-impact.service.js';
import { IncidentRecordService } from './services/incident-record.service.js';
import { LinkedPageService } from './services/linked-page.service.js';
import { LocalTimeService } from './services/local-time.service.js';
import { NoticeService } from './services/notice.service.js';
import { PageImportService } from './services/page-import.service.js';
import { PageSettingsService } from './services/page-settings.service.js';
import { PostmortemService } from './services/postmortem.service.js';
import { TemplateService } from './services/template.service.js';
import { TemplateImportService } from './services/template-import.service.js';

/**
 * Builds the services that read and change what the page shows (F50, design part 1 §3).
 *
 * @param store - the open store.
 * @param parts - the clock and the randomness.
 * @returns the services.
 */
export function createStatusContentServices(
  store: IStatusStore,
  { clock, random }: IStatusModuleParts,
): IStatusContentServices {
  const statuses = new ComponentStatusService(random);
  const history = new ComponentHistoryService(random);
  const localTimes = new LocalTimeService(clock);
  const startDates = new ComponentStartDateService(localTimes, history);
  const impacts = new IncidentImpactService();
  const records = new IncidentRecordService(impacts, history, statuses);
  const notices = new NoticeService();
  const merges = new ImportMergeService(store, new ImportedRowService(), clock);
  const pageSettings = new PageSettingsService(store, statuses, random);
  return {
    pageSettings,
    pageImports: new PageImportService(merges, pageSettings),
    components: new ComponentService(store, statuses, startDates, random),
    componentChecks: new ComponentCheckService(store),
    componentGroups: new ComponentGroupService(store, random),
    componentOrder: new ComponentOrderService(store),
    componentImports: new ComponentImportService(merges, { statuses, history, localTimes }),
    componentDayImports: new ComponentDayImportService(merges, localTimes),
    eventImports: new EventImportService(store, merges, { statuses, history }, impacts),
    incidents: new IncidentService(store, records, notices, random),
    postmortems: new PostmortemService(store),
    incidentChecks: new IncidentCheckReadingService(store.reader),
    events: new EventReadService(store),
    changeLog: new ChangeLogService(store.reader),
    downtimes: new DowntimeService(store, records, notices, random),
    downtimeOverlaps: new DowntimeOverlapService(store),
    emergencyConflicts: new EmergencyConflictService(store),
    linkedPages: new LinkedPageService(store, random),
    templates: new TemplateService(store, random),
    templateImports: new TemplateImportService(merges),
    importMerges: merges,
  };
}
