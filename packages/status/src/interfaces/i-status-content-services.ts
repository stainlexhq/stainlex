import type { ChangeLogService } from '../services/change-log.service.js';
import type { ComponentService } from '../services/component.service.js';
import type { ComponentCheckService } from '../services/component-check.service.js';
import type { ComponentDayImportService } from '../services/component-day-import.service.js';
import type { ComponentImportService } from '../services/component-import.service.js';
import type { ComponentGroupService } from '../services/component-group.service.js';
import type { ComponentOrderService } from '../services/component-order.service.js';
import type { DowntimeService } from '../services/downtime.service.js';
import type { DowntimeOverlapService } from '../services/downtime-overlap.service.js';
import type { EmergencyConflictService } from '../services/emergency-conflict.service.js';
import type { EventImportService } from '../services/event-import.service.js';
import type { EventReadService } from '../services/event-read.service.js';
import type { IncidentService } from '../services/incident.service.js';
import type { IncidentCheckReadingService } from '../services/incident-check-reading.service.js';
import type { ImportMergeService } from '../services/import-merge.service.js';
import type { LinkedPageService } from '../services/linked-page.service.js';
import type { PageImportService } from '../services/page-import.service.js';
import type { PageSettingsService } from '../services/page-settings.service.js';
import type { PostmortemService } from '../services/postmortem.service.js';
import type { TemplateImportService } from '../services/template-import.service.js';
import type { TemplateService } from '../services/template.service.js';

/** The services that read and change what the page shows (F50, design part 1 §3). Later tasks add theirs. */
export interface IStatusContentServices {
  /** The page itself: making it, and its name, look and links. */
  readonly pageSettings: PageSettingsService;
  /** What an import from another status page brings of its settings. */
  readonly pageImports: PageImportService;
  /** The components. */
  readonly components: ComponentService;
  /** The checks that watch them. */
  readonly componentChecks: ComponentCheckService;
  /** Their groups. */
  readonly componentGroups: ComponentGroupService;
  /** The order of both. */
  readonly componentOrder: ComponentOrderService;
  /** What an import from another status page brings of them. */
  readonly componentImports: ComponentImportService;
  /** What it brings of their uptime. */
  readonly componentDayImports: ComponentDayImportService;
  /** What an import from another status page brings of incidents and planned downtime. */
  readonly eventImports: EventImportService;
  /** The incidents, drafts and past ones included. */
  readonly incidents: IncidentService;
  /** What the team wrote about them afterwards. */
  readonly postmortems: PostmortemService;
  /** What the checks say of an incident's components. */
  readonly incidentChecks: IncidentCheckReadingService;
  /** Incidents and planned downtime together, to read. */
  readonly events: EventReadService;
  /** What was done to each of them, and to everything else. */
  readonly changeLog: Pick<ChangeLogService, 'readChangesSince' | 'hasChange' | 'list'>;
  /** The planned downtime. */
  readonly downtimes: DowntimeService;
  /** What a planned downtime would overlap with. */
  readonly downtimeOverlaps: DowntimeOverlapService;
  /** The changes made without the admin that did not fit, and wait for a person. */
  readonly emergencyConflicts: EmergencyConflictService;
  /** The list of other status pages, the hub. */
  readonly linkedPages: LinkedPageService;
  /** The ready texts for incidents and downtime. */
  readonly templates: TemplateService;
  /** What an import from another status page brings of them. */
  readonly templateImports: TemplateImportService;
  /** The rule by which an import runs again, for the rows that are no page content. */
  readonly importMerges: ImportMergeService;
}
