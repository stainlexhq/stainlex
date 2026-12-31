import { importActions } from '../constants/import-actions.constant.js';
import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IKeptRow } from '../interfaces/i-import-merge.js';
import type { IImportedDowntime, IImportedIncident } from '../interfaces/i-imported-event.js';
import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IRecordStart } from '../interfaces/i-record-start.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import { readPresentEvents, toEventText } from './event-import-content.function.js';
import { toClaimStatements, toEventStatements } from './event-import-statements.function.js';
import type { ImportMergeService } from './import-merge.service.js';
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
 * Each call is one batch and one row of the change log, however many it brings. It adds what is missing, refreshes what nobody has
 * changed here, and touches nothing else ({@link ImportMergeService}). A downtime that began or ended here at its time counts as
 * changed: written over, its steps would run twice.
 *
 * **Nobody is told of any, neither now nor later.** No notice is made, each update counts as told, and downtime that is still to
 * come has every message switched off. What a person writes here afterwards is told as usual.
 *
 * The components show what the incidents claim: open ones now, those of the past in the record. All of it is worked out from
 * the updates by the rules of `IncidentService`, so a later change here finds nothing that contradicts itself.
 */
export class EventImportService {
  /**
   * @param merges - lets the import run again.
   * @param components - keep what the components showed.
   * @param impacts - works out how bad an incident is.
   */
  constructor(
    private readonly merges: ImportMergeService,
    private readonly components: IComponentServices,
    private readonly impacts: IncidentImpactService,
  ) {}

  /**
   * Writes incidents, after the components.
   *
   * @param request - for whom.
   * @param incidents - the incidents.
   * @returns what somebody changed here, so that it stays.
   */
  writeIncidents(
    request: IContentRequest,
    incidents: readonly IImportedIncident[],
  ): Promise<readonly IKeptRow[]> {
    return this.write(request, importActions.incidents, (pageComponentIds) =>
      incidents.map((incident) => toIncidentRecord(incident, pageComponentIds, this.impacts)),
    );
  }

  /**
   * Writes planned downtime, after the components. What is still to come starts and ends here at its time.
   *
   * @param request - for whom.
   * @param downtimes - the downtime.
   * @returns what somebody changed here, so that it stays.
   */
  writeDowntimes(
    request: IContentRequest,
    downtimes: readonly IImportedDowntime[],
  ): Promise<readonly IKeptRow[]> {
    return this.write(request, importActions.downtimes, (pageComponentIds) =>
      downtimes.map((downtime) => toDowntimeRecord(downtime, pageComponentIds)),
    );
  }

  /** Writes one batch, logged as a change of the page. */
  private write(
    request: IContentRequest,
    action: string,
    toRecords: (pageComponentIds: ReadonlySet<string>) => IImportedEventRecord[],
  ): Promise<readonly IKeptRow[]> {
    const { pageId } = request.change;
    const kind = ImportedRowKind.incident;
    return this.merges.write(request, action, async (context) => {
      const { atMs, reader } = context;
      const components = await reader.readAll<IComponentIdRow>({
        sql: 'SELECT id FROM component WHERE pageId = ?1',
        values: [pageId],
      });
      const records = toRecords(new Set(components.map(({ id }) => id)));
      const presents = await readPresentEvents(
        reader,
        records.map(({ event }) => event.id),
      );
      const candidates = records.map((record) => ({
        ...{ id: record.event.id, incoming: toEventText(record) },
        present: presents.get(record.event.id) ?? null,
      }));
      const { dueIds, keptIds, notes } = await this.merges.sort(context, kind, candidates);
      const dueRecords = records.filter(({ event }) => dueIds.has(event.id));
      const names = dueRecords.map(({ event }) => event.name);
      return {
        statements:
          dueRecords.length === 0 ? [] : await this.planRecords(reader, pageId, dueRecords, atMs),
        ...{ notes, writtenTexts: [{ name: 'events', text: names.join('\n') }] },
        kept: keptIds.map((id) => ({ kind, id })),
      };
    });
  }

  /** @returns the statements that write some incidents or downtimes, and what their components showed. */
  private async planRecords(
    reader: IStatusReader,
    pageId: string,
    records: readonly IImportedEventRecord[],
    atMs: number,
  ): Promise<IStatusStatement[]> {
    return [
      ...toEventStatements(pageId, records),
      ...toClaimStatements(records),
      ...(await this.planSpans(reader, records)),
      ...this.components.statuses.toSpanStatements(pageId, atMs),
    ];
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
