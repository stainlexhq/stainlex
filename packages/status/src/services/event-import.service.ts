import { importActions } from '../constants/import-actions.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IImportedDowntime, IImportedIncident } from '../interfaces/i-imported-event.js';
import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IRecordStart } from '../interfaces/i-record-start.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import { toClaimStatements, toEventStatements } from './event-import-statements.function.js';
import { toDowntimeRecord, toIncidentRecord } from './imported-event.function.js';
import type { IncidentImpactService } from './incident-impact.service.js';

/** The id of a component. */
interface IComponentIdRow {
  id: string;
}

/** The services that keep what the components showed. */
interface IComponentServices {
  /** Keeps the record of what each component shows. */
  statuses: ComponentStatusService;
  /** Works that record out again. */
  history: ComponentHistoryService;
}

/**
 * Writes the incidents and the planned downtime of another status page under the ids and the times they had there (F50, design part
 * 3 §13).
 *
 * @remarks
 * Each call is one batch and one row of the change log, however many it brings. One that is there already is written over, so that a
 * batch can come twice. What an import may write over is for its caller to know.
 *
 * **Nobody is told of any, neither now nor later.** No notice is made, each update counts as told, and downtime that is still to
 * come has every message switched off. What a person writes here afterwards is told as usual.
 *
 * The components show what the incidents claim: open ones now, those of the past in the record. All of it is worked out from
 * the updates by the rules of `IncidentService`, so a later change here finds nothing that contradicts itself.
 */
export class EventImportService {
  /**
   * @param store - writes the page.
   * @param components - keep what the components showed.
   * @param impacts - works out how bad an incident is.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'contentWrites'>,
    private readonly components: IComponentServices,
    private readonly impacts: IncidentImpactService,
  ) {}

  /**
   * Writes incidents, after the components.
   *
   * @param request - for whom.
   * @param incidents - the incidents.
   * @returns the change as logged.
   */
  writeIncidents(
    request: IContentRequest,
    incidents: readonly IImportedIncident[],
  ): Promise<IChangeRecord> {
    const names = incidents.map(({ name }) => name);
    return this.write(request, importActions.incidents, names, (pageComponentIds) =>
      incidents.map((incident) => toIncidentRecord(incident, pageComponentIds, this.impacts)),
    );
  }

  /**
   * Writes planned downtime, after the components. What is still to come starts and ends here at its time.
   *
   * @param request - for whom.
   * @param downtimes - the downtime.
   * @returns the change as logged.
   */
  writeDowntimes(
    request: IContentRequest,
    downtimes: readonly IImportedDowntime[],
  ): Promise<IChangeRecord> {
    const names = downtimes.map(({ name }) => name);
    return this.write(request, importActions.downtimes, names, (pageComponentIds) =>
      downtimes.map((downtime) => toDowntimeRecord(downtime, pageComponentIds)),
    );
  }

  /** Writes one batch, logged as a change of the page. */
  private write(
    { change, seenRevision }: IContentRequest,
    action: string,
    names: readonly string[],
    toRecords: (pageComponentIds: ReadonlySet<string>) => IImportedEventRecord[],
  ): Promise<IChangeRecord> {
    const { pageId } = change;
    const { statuses } = this.components;
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...{ ...change, action, target: { kind: ChangeTargetKind.page, id: pageId } },
        writtenTexts: [{ name: 'events', text: names.join('\n') }],
      },
      plan: async ({ atMs, reader }) => {
        const components = await reader.readAll<IComponentIdRow>({
          sql: 'SELECT id FROM component WHERE pageId = ?1',
          values: [pageId],
        });
        const records = toRecords(new Set(components.map(({ id }) => id)));
        return {
          statements: [
            ...toEventStatements(pageId, records),
            ...toClaimStatements(records),
            ...(await this.planSpans(reader, records)),
            ...statuses.toSpanStatements(pageId, atMs),
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /** Works out again what the components showed, each from the first moment that the batch changes. */
  private async planSpans(
    reader: IStatusReader,
    records: readonly IImportedEventRecord[],
  ): Promise<IStatusStatement[]> {
    const present = await reader.readAll<IRecordStart>({
      sql: `SELECT componentId, MIN(startedAt) AS startMs FROM componentClaim
  WHERE claimedBy IN (SELECT value FROM json_each(?1)) GROUP BY componentId`,
      values: [JSON.stringify(records.map(({ event }) => event.id))],
    });
    const starts = new Map(present.map(({ componentId, startMs }) => [componentId, startMs]));
    for (const { componentId, startedAt } of records.flatMap(({ claims }) => claims)) {
      starts.set(componentId, Math.min(startedAt, starts.get(componentId) ?? Infinity));
    }
    if (starts.size === 0) return [];
    return this.components.history.planSpans(
      reader,
      [...starts].map(([componentId, startMs]) => ({ componentId, startMs })),
    );
  }
}
