import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IApiV2Component } from '../interfaces/i-api-v2-component.js';
import type { IApiV2Content } from '../interfaces/i-api-v2-content.js';
import type { ApiV2EventStatus, IApiV2Event } from '../interfaces/i-api-v2-event.js';
import type { IApiV2Incident } from '../interfaces/i-api-v2-incident.js';
import type { IApiV2Page } from '../interfaces/i-api-v2-page.js';
import type { IApiV2Summary } from '../interfaces/i-api-v2-summary.js';
import type { IPageFile } from '../interfaces/i-page-file.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { ApiV2ComponentService } from './api-v2-component.service.js';
import type { ApiV2IncidentService } from './api-v2-incident.service.js';
import { mapLinkedPages, mapPageStatus } from './api-v2-linked-page.function.js';
import { toHeadlineText } from './headline-parts.function.js';
import { createOffsetTimeWriter, type TimeWriter } from './offset-time.function.js';
import type { PageEventsService } from './page-events.service.js';
import type { PageHeadlineService } from './page-headline.service.js';

/** How many incidents, and how many maintenances, the two full lists hold, as Statuspage's (raw 15 §9.1). */
const mostRecentCount = 50;

// The states of the documented lists (raw 15 §9.1).
const { investigating, identified, monitoring, scheduled, inProgress, verifying } =
  PublicEventState;
const unresolvedStatuses: readonly ApiV2EventStatus[] = [investigating, identified, monitoring];
const upcomingStatuses: readonly ApiV2EventStatus[] = [scheduled];
const activeStatuses: readonly ApiV2EventStatus[] = [inProgress, verifying];

/**
 * Draws the `/api/v2` files, so that a tool that reads Statuspage's reads ours (F50, task 1766, design part 3 §11).
 *
 * @remarks
 * The keys and types are those of the live files, in raw 15 §9, retrieved 2026-12-28. What we do not have is `null`. Every
 * file is a part of the summary, or one incident or component of it.
 *
 * **The file of one incident or component says in `page.updated_at` when that one last changed**, and not when the page
 * did. Else each change would write a file for every component, 1,100 at the design's load (part 3 §18).
 */
export class ApiV2SummaryService {
  /**
   * @param components - maps components and groups.
   * @param incidents - maps incidents and maintenances.
   * @param events - sorts the events, for the headline.
   * @param headlines - says what a hub's status is in words.
   */
  constructor(
    private readonly components: ApiV2ComponentService,
    private readonly incidents: ApiV2IncidentService,
    private readonly events: PageEventsService,
    private readonly headlines: PageHeadlineService,
  ) {}

  /**
   * @param model - the public model.
   * @returns the files, `summary.json` last. The same model gives the same bytes.
   */
  createFiles(model: ISiteModel): IPageFile[] {
    const writeTime = createOffsetTimeWriter(model.page.timeZone);
    const components = this.components.mapComponents(model, writeTime);
    const incidents = this.incidents.mapIncidents(model, components, writeTime);
    const maintenances = this.incidents.mapMaintenances(model, components, writeTime);
    const headline = this.headlines.resolveHeadline(model, this.events.sortEvents(model));
    const summary: IApiV2Summary = {
      page: mapPage(model.page, writeTime(model.changedAtMs)),
      components,
      incidents: selectByStatus(incidents, unresolvedStatuses),
      scheduled_maintenances: selectByStatus(maintenances, [
        ...upcomingStatuses,
        ...activeStatuses,
      ]),
      status: mapPageStatus(model, toHeadlineText(headline)),
      ...mapLinkedPages(model, writeTime),
    };
    const { page, status } = summary;
    const createMaintenanceFile = (name: string, selected: typeof maintenances): IPageFile =>
      createFile(name, { page, scheduled_maintenances: selected });
    return [
      ...createIncidentFiles(model.page, incidents),
      ...createComponentFiles(model, components, writeTime),
      createFile('status', { page, status }),
      createFile('components', { page, components }),
      createFile('incidents', { page, incidents: incidents.slice(0, mostRecentCount) }),
      createFile('incidents/unresolved', { page, incidents: summary.incidents }),
      createMaintenanceFile('scheduled-maintenances', maintenances.slice(0, mostRecentCount)),
      createMaintenanceFile(
        'scheduled-maintenances/upcoming',
        selectByStatus(maintenances, upcomingStatuses),
      ),
      createMaintenanceFile(
        'scheduled-maintenances/active',
        selectByStatus(maintenances, activeStatuses),
      ),
      createFile('summary', summary),
    ];
  }
}

/** @returns the page as every file names it. */
function mapPage({ id, name, url, timeZone }: ISitePage, updatedAt: string): IApiV2Page {
  return { id, name, url, time_zone: timeZone, updated_at: updatedAt };
}

/** @returns the events in one of some states. */
function selectByStatus<Event extends IApiV2Event>(
  events: readonly Event[],
  statuses: readonly ApiV2EventStatus[],
): Event[] {
  return events.filter(({ status }) => statuses.includes(status));
}

/** @returns a file for each incident. */
function createIncidentFiles(page: ISitePage, incidents: readonly IApiV2Incident[]): IPageFile[] {
  return incidents.map((incident) =>
    createFile(`incidents/${incident.id}`, {
      page: mapPage(page, incident.updated_at),
      incident,
    }),
  );
}

/** @returns a file for each component and each group. A group's file changes with the group and with its components. */
function createComponentFiles(
  { page, groups, components: siteComponents }: ISiteModel,
  components: readonly IApiV2Component[],
  writeTime: TimeWriter,
): IPageFile[] {
  const changedAtById = new Map(groups.map(({ id, updatedAtMs }) => [id, updatedAtMs]));
  for (const { id, groupId, updatedAtMs } of siteComponents) {
    changedAtById.set(id, updatedAtMs);
    if (groupId !== null) {
      changedAtById.set(groupId, Math.max(updatedAtMs, changedAtById.get(groupId) ?? 0));
    }
  }
  return components.map((component) =>
    createFile(`components/${component.id}`, {
      page: mapPage(page, writeTime(changedAtById.get(component.id) ?? 0)),
      component,
    }),
  );
}

/** @returns one file, at its key in the store. */
function createFile(name: string, content: IApiV2Content): IPageFile {
  return { key: `api/v2/${name}.json`, body: new TextEncoder().encode(JSON.stringify(content)) };
}
